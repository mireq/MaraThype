import atexit
import base64
import hashlib
import os
import secrets
import time
from urllib.parse import urlencode, urlsplit

import requests
from cryptography.fernet import Fernet
from flask import Flask, abort, jsonify, redirect, request
from psycopg_pool import ConnectionPool


app = Flask(__name__, static_folder=None)
database_url = os.environ["DATABASE_URL"]
client_id = os.environ["GOOGLE_CLIENT_ID"]
client_secret = os.environ["GOOGLE_CLIENT_SECRET"]
redirect_uri = os.environ["GOOGLE_REDIRECT_URI"]
origin = urlsplit(redirect_uri)
if origin.scheme != "https" or not origin.netloc or redirect_uri != f"https://{origin.netloc}/api/oauth/callback":
	raise ValueError("GOOGLE_REDIRECT_URI must be the HTTPS callback URL")
encryption = Fernet(os.environ["SECRET_KEY"])
pool = ConnectionPool(database_url, min_size=1, max_size=4, num_workers=1, timeout=5, open=True)
atexit.register(pool.close)

DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata"
SESSION_COOKIE = "__Host-zen-type"
LOGIN_COOKIE = "__Host-zen-type-login"
SESSION_LIFETIME = "6 months"
RENEW_BEFORE_SECONDS = 60
REFRESH_LEASE = "30 seconds"
REFRESH_WAIT_SECONDS = 12
REFRESH_POLL_SECONDS = 0.25
COOKIE_OPTIONS = dict(secure=True, httponly=True, samesite="Lax", path="/")


@app.after_request
def private_response(response):
	response.headers["Cache-Control"] = "no-store"
	response.headers["Referrer-Policy"] = "no-referrer"
	return response


@app.before_request
def require_same_origin():
	if request.method == "POST" and request.origin != f"{origin.scheme}://{origin.netloc}":
		abort(403)


def session_hash():
	return hashlib.sha256(request.cookies.get(SESSION_COOKIE, "").encode()).digest()


def google_token(**grant):
	try:
		response = requests.post(
			"https://oauth2.googleapis.com/token",
			data=dict(client_id=client_id, client_secret=client_secret, **grant),
			timeout=10, allow_redirects=False,
		)
		token = response.json()
	except requests.RequestException:
		abort(502)
	if not isinstance(token, dict):
		abort(502)
	if response.status_code == 400 and token.get("error") == "invalid_grant":
		return None
	if response.status_code != 200 or not isinstance(token.get("access_token"), str) or not token["access_token"]:
		abort(502)
	if type(token.get("expires_in")) is not int or token["expires_in"] <= 0:
		abort(502)
	if "refresh_token" in token and (not isinstance(token["refresh_token"], str) or not token["refresh_token"]):
		abort(502)
	if token.get("scope", DRIVE_SCOPE) != DRIVE_SCOPE:
		return None
	return token


@app.get("/api/oauth/login")
def login():
	state = secrets.token_urlsafe(32)
	verifier = secrets.token_urlsafe(32)
	challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
	query = urlencode(dict(
		client_id=client_id, redirect_uri=redirect_uri, response_type="code",
		scope=DRIVE_SCOPE, access_type="offline", prompt="consent", state=state,
		code_challenge=challenge, code_challenge_method="S256",
	))
	response = redirect("https://accounts.google.com/o/oauth2/v2/auth?" + query)
	response.set_cookie(LOGIN_COOKIE, state + "." + verifier, max_age=600, **COOKIE_OPTIONS)
	return response


@app.get("/api/oauth/callback")
def callback():
	state, _, verifier = request.cookies.get(LOGIN_COOKIE, "").partition(".")
	if not verifier or not secrets.compare_digest(state.encode(), request.args.get("state", "").encode()):
		abort(400)
	if request.args.get("error"):
		response = redirect("/app/?drive=cancelled")
		response.delete_cookie(LOGIN_COOKIE, **COOKIE_OPTIONS)
		return response
	code = request.args.get("code")
	if not code:
		abort(400)
	token = google_token(grant_type="authorization_code", code=code, code_verifier=verifier, redirect_uri=redirect_uri)
	if not token or not token.get("refresh_token") or token.get("scope") != DRIVE_SCOPE:
		abort(403)
	session_id = secrets.token_urlsafe(32)
	with pool.connection() as connection:
		connection.execute("DELETE FROM drive_sessions WHERE session_hash = %s", (session_hash(),))
		expires_at = connection.execute(
			"""INSERT INTO drive_sessions (session_hash, refresh_token, expires_at, access_token, access_expires_at)
			VALUES (%s, %s, now() + %s::interval, %s, now() + make_interval(secs => %s)) RETURNING expires_at""",
			(hashlib.sha256(session_id.encode()).digest(), encryption.encrypt(token["refresh_token"].encode()),
			 SESSION_LIFETIME, encryption.encrypt(token["access_token"].encode()), token["expires_in"]),
		).fetchone()[0]
	response = redirect("/app/?drive=connected")
	response.delete_cookie(LOGIN_COOKIE, **COOKIE_OPTIONS)
	response.set_cookie(SESSION_COOKIE, session_id, expires=expires_at, **COOKIE_OPTIONS)
	return response


def end_session(status):
	response = app.response_class(status=status)
	response.delete_cookie(SESSION_COOKIE, **COOKIE_OPTIONS)
	response.delete_cookie(LOGIN_COOKIE, **COOKIE_OPTIONS)
	return response


@app.post("/api/oauth/token")
def access_token():
	if not request.cookies.get(SESSION_COOKIE):
		abort(401)
	session = session_hash()
	rejected = request.args.get("refresh") == "1"
	deadline = time.monotonic() + REFRESH_WAIT_SECONDS
	# A short lease serializes rotation across tabs without holding a connection during Google's request.
	while True:
		with pool.connection() as connection:
			row = connection.execute(
				"""SELECT access_token, floor(extract(epoch FROM access_expires_at - now()))::integer,
					refreshing_until > now() FROM drive_sessions
				WHERE session_hash = %s AND expires_at > now()""", (session,),
			).fetchone()
			if not row:
				return end_session(401)
			cached, remaining, refreshing = row
			if not refreshing:
				if not rejected and cached and remaining and remaining > RENEW_BEFORE_SECONDS:
					return jsonify(access_token=encryption.decrypt(cached).decode(), expires_in=remaining)
				claim = connection.execute(
					"""UPDATE drive_sessions SET refreshing_until = now() + %s::interval, access_token = NULL,
					access_expires_at = NULL WHERE session_hash = %s AND expires_at > now()
					AND (refreshing_until IS NULL OR refreshing_until <= now()) AND access_token IS NOT DISTINCT FROM %s
					RETURNING refresh_token, refreshing_until""",
					(REFRESH_LEASE, session, cached),
				).fetchone()
				if claim:
					refresh_token, lease = claim
					break
		if time.monotonic() >= deadline:
			abort(503)
		rejected = False
		time.sleep(REFRESH_POLL_SECONDS)

	try:
		token = google_token(grant_type="refresh_token", refresh_token=encryption.decrypt(refresh_token).decode())
	except Exception:
		with pool.connection() as connection:
			connection.execute("UPDATE drive_sessions SET refreshing_until = NULL WHERE session_hash = %s AND refreshing_until = %s", (session, lease))
		raise
	with pool.connection() as connection:
		if not token:
			connection.execute("DELETE FROM drive_sessions WHERE session_hash = %s AND refreshing_until = %s", (session, lease))
			return end_session(401)
		if "refresh_token" in token:
			refresh_token = encryption.encrypt(token["refresh_token"].encode())
		updated = connection.execute(
			"""UPDATE drive_sessions SET refresh_token = %s, expires_at = now() + %s::interval,
				access_token = %s, access_expires_at = now() + make_interval(secs => %s), refreshing_until = NULL
			WHERE session_hash = %s AND refreshing_until = %s AND expires_at > now() RETURNING expires_at""",
			(refresh_token, SESSION_LIFETIME, encryption.encrypt(token["access_token"].encode()), token["expires_in"], session, lease),
		).fetchone()
		if not updated:
			abort(401)
	response = jsonify(access_token=token["access_token"], expires_in=token["expires_in"])
	response.set_cookie(SESSION_COOKIE, request.cookies[SESSION_COOKIE], expires=updated[0], **COOKIE_OPTIONS)
	return response


@app.post("/api/oauth/logout")
def logout():
	with pool.connection() as connection:
		connection.execute("DELETE FROM drive_sessions WHERE session_hash = %s", (session_hash(),))
		return end_session(204)
