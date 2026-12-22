import hashlib
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier, Event
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import psycopg
from cryptography.fernet import Fernet


ORIGIN = "https://example.test"


class DriveSessionTest(unittest.TestCase):
	@patch("requests.post")
	def test_session(self, post):
		with patch.dict(os.environ, {
			"DATABASE_URL": os.environ["TEST_DATABASE_URL"],
			"GOOGLE_CLIENT_ID": "client",
			"GOOGLE_CLIENT_SECRET": "secret",
			"GOOGLE_REDIRECT_URI": ORIGIN + "/api/oauth/callback",
			"SECRET_KEY": Fernet.generate_key().decode(),
		}):
			import wsgi

		with psycopg.connect(wsgi.database_url) as connection:
			connection.execute(Path(__file__).with_name("schema.sql").read_text())

		client = wsgi.app.test_client()
		client.environ_base["HTTP_ORIGIN"] = ORIGIN
		token_url = ORIGIN + "/api/oauth/token"
		refresh_url = token_url + "?refresh=1"
		logout_url = ORIGIN + "/api/oauth/logout"

		def connect():
			login = client.get(ORIGIN + "/api/oauth/login")
			query = parse_qs(urlsplit(login.location).query)
			callback = query["redirect_uri"][0]
			self.assertEqual(client.get(callback + "?state=wrong&code=test").status_code, 400)
			post.return_value.status_code = 200
			post.return_value.json.return_value = dict(
				access_token="first", expires_in=3600, refresh_token="private", scope=wsgi.DRIVE_SCOPE,
			)
			response = client.get(callback, query_string=dict(state=query["state"][0], code="test"))
			self.assertEqual(response.status_code, 302)
			self.assertEqual(response.location, "/app/?drive=connected")
			cookie = client.get_cookie(wsgi.SESSION_COOKIE, domain="example.test")
			self.assertTrue(cookie.secure and cookie.http_only and cookie.expires)
			with psycopg.connect(wsgi.database_url) as connection:
				row = connection.execute(
					"SELECT refresh_token, date_trunc('second', expires_at) FROM drive_sessions WHERE session_hash = %s",
					(hashlib.sha256(cookie.value.encode()).digest(),),
				).fetchone()
				self.assertEqual(wsgi.encryption.decrypt(row[0]), b"private")
				self.assertEqual(cookie.expires, row[1])
			return cookie

		cookie = connect()
		session_hash = hashlib.sha256(cookie.value.encode()).digest()
		post.reset_mock()
		cached = client.post(token_url)
		self.assertEqual(cached.json["access_token"], "first")
		self.assertTrue(0 < cached.json["expires_in"] <= 3600)
		post.assert_not_called()
		with psycopg.connect(wsgi.database_url) as connection:
			connection.execute("""UPDATE drive_sessions SET expires_at = now() + interval '1 minute',
				access_expires_at = now() + interval '30 seconds' WHERE session_hash = %s""", (session_hash,))
		self.assertEqual(client.post(token_url, headers={"Origin": "https://other.test"}).status_code, 403)
		post.return_value.status_code = 503
		self.assertEqual(client.post(token_url).status_code, 502)
		post.return_value.status_code = 200
		post.return_value.json.return_value = dict(access_token="second", expires_in=3600, refresh_token="rotated")
		response = client.post(token_url)
		self.assertEqual(response.json, dict(access_token="second", expires_in=3600))
		renewed = client.get_cookie(wsgi.SESSION_COOKIE, domain="example.test")
		with psycopg.connect(wsgi.database_url) as connection:
			expiry, expected = connection.execute(
				"SELECT expires_at, now() + interval '6 months' FROM drive_sessions WHERE session_hash = %s",
				(session_hash,),
			).fetchone()
			self.assertLess(abs((expected - expiry).total_seconds()), 10)
			self.assertLess(abs((expiry - renewed.expires).total_seconds()), 1)
		self.assertEqual(post.call_args.kwargs["data"]["refresh_token"], "private")
		post.reset_mock()
		self.assertEqual(client.post(token_url).json["access_token"], "second")
		post.assert_not_called()
		post.return_value.status_code = 400
		post.return_value.json.return_value = dict(error="invalid_grant")
		self.assertEqual(client.post(refresh_url).status_code, 401)
		self.assertEqual(post.call_args.kwargs["data"]["refresh_token"], "rotated")
		client.set_cookie(cookie.key, cookie.value, domain="example.test")
		post.reset_mock()
		self.assertEqual(client.post(token_url).status_code, 401)
		post.assert_not_called()
		cookie = connect()
		with psycopg.connect(wsgi.database_url) as connection:
			connection.execute("UPDATE drive_sessions SET expires_at = now() WHERE session_hash = %s", (hashlib.sha256(cookie.value.encode()).digest(),))
		post.reset_mock()
		self.assertEqual(client.post(token_url).status_code, 401)
		post.assert_not_called()
		sessions = []
		for _ in range(8):
			client.delete_cookie(wsgi.SESSION_COOKIE, domain="example.test")
			sessions.append(connect())
		with psycopg.connect(wsgi.database_url) as connection:
			connection.execute(
				"UPDATE drive_sessions SET access_token = NULL, access_expires_at = NULL WHERE session_hash = ANY(%s)",
				([hashlib.sha256(session.value.encode()).digest() for session in sessions],),
			)
		overlap = Barrier(len(sessions), timeout=5)

		def parallel_google(*args, **kwargs):
			overlap.wait()
			return post.return_value

		def another_tab(url, session):
			tab = wsgi.app.test_client()
			tab.set_cookie(session.key, session.value, domain="example.test")
			return tab.post(url, headers={"Origin": ORIGIN})

		post.side_effect = parallel_google
		with ThreadPoolExecutor(max_workers=len(sessions)) as threads:
			responses = [threads.submit(another_tab, token_url, session) for session in sessions]
			for response in responses:
				self.assertEqual(response.result().status_code, 200)

		cookie = sessions[-1]
		started = Event()
		release = Event()

		def slow_google(*args, **kwargs):
			started.set()
			self.assertTrue(release.wait(5))
			return post.return_value

		post.side_effect = slow_google
		post.reset_mock()
		with ThreadPoolExecutor(max_workers=2) as threads:
			first = threads.submit(another_tab, refresh_url, cookie)
			self.assertTrue(started.wait(5))
			stats = wsgi.pool.get_stats()
			self.assertEqual(stats["pool_available"], stats["pool_size"])
			second = threads.submit(another_tab, token_url, cookie)
			release.set()
			self.assertEqual(first.result().status_code, 200)
			self.assertEqual(second.result().status_code, 200)
			post.assert_called_once()
			started.clear()
			release.clear()
			pending = threads.submit(another_tab, refresh_url, cookie)
			self.assertTrue(started.wait(5))
			self.assertEqual(client.post(logout_url).status_code, 204)
			release.set()
			self.assertEqual(pending.result().status_code, 401)
		client.set_cookie(cookie.key, cookie.value, domain="example.test")
		self.assertEqual(client.post(token_url).status_code, 401)
