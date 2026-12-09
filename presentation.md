Design and build a product description page for the cozy typing-training
software described in the project context.

You have no access to the Impeccable skill. Follow the design direction and
quality rules below directly.

PRODUCT TRUTH

Use the project description and existing code as the source of truth. Inspect
existing branding, assets, components, routes, and features before designing.

Preserve any established product name, logo, confirmed brand colors, and
important visual decisions. The design values below are the starting direction
where the project has no established equivalent.

Do not invent features, prices, user counts, testimonials, results, or
performance claims. Use real product capabilities and real destinations.
If you show an illustrative typing session, make it clear that it is a
demonstration rather than a real user's statistics.

GOAL

Create a welcoming product page that helps a visitor understand the software,
imagine using it, and take the next real step.

The first viewport should communicate:

- What the product is.
- Why someone would enjoy using it.
- What typing practice feels like.
- One clear primary action, linked to a working product flow.

Do not write a generic productivity page. The product is about a pleasant
typing practice experience. Use the actual project description to decide which
benefits deserve emphasis.

VISUAL DIRECTION

Create a quiet, tactile atmosphere inspired by a comfortable desk, a favorite
book, and an unhurried daily ritual. The page should feel warm, focused, and
grown-up. Avoid childish illustrations, fake gamification, excessive
decoration, and stock SaaS styling.

Use a light theme as the initial direction unless the existing product has an
established theme that should take precedence.

Suggested palette:

- Page background: warm paper, #F7F2E9.
- Raised surface: pale cream, #FFFCF6.
- Main text: deep brown ink, #302820.
- Secondary text: muted brown, #66594C.
- Primary action: deep forest green, #315441, with light text.
- Primary action hover: darker green, #243F30.
- Secondary accent: muted terracotta, #A45D45.
- Quiet border: warm stone, #D8CBB9.
- Focus ring: dark green, #315441, clearly separated from its background.

Treat these as design tokens, not random colors to scatter throughout the CSS.
Use the deep green consistently for the primary action and meaningful
interactive states. Use terracotta sparingly for emphasis or small details.
Do not use color alone to communicate status.

Check contrast in the actual rendered combinations. Body and placeholder text
must reach at least 4.5:1. Large text must reach at least 3:1. Adjust the
proposed colors if needed. Derive secondary text colors from the warm palette
instead of adding unrelated cool grays.

TYPOGRAPHY

If the project already has a suitable type system, extend it. Otherwise:

- Use Fraunces for display headings. Choose a restrained, warm setting.
- Use Source Sans 3 for body copy, navigation, buttons, and form labels.
- Use a readable monospace face such as IBM Plex Mono only for typing samples,
  keyboard-related content, and numeric data.

Self-host fonts if the project supports it. Load only the families and weights
used. Provide sensible fallbacks and avoid invisible text or large layout
shifts during font loading.

Build a clear hierarchy:

- Desktop hero heading: approximately 3.5–5rem, responsive with clamp().
- Mobile hero heading: approximately 2.5–3.25rem.
- Section headings: approximately 2–3rem.
- Body text: approximately 1–1.125rem with comfortable line height.
- Long body copy: aim for a readable measure around 45–75 characters.

Use sentence case and direct language. Avoid all-caps labels as decoration.
Do not put a small eyebrow label above every heading. Let headings carry their
own meaning. Keep heading letter spacing no tighter than -0.04em.

LAYOUT AND CONTENT

Design the composition around the real product and its content. Do not start
with a generic template and paint it beige.

Use a clear reading order and purposeful variation in section size and
spacing. Group related items tightly and separate major sections generously.
Use a spacing scale based on 4px rather than arbitrary one-off values.

Suggested structure, adapted to the project:

1. A restrained header with the product identity, useful navigation, and the
   primary action.
2. A distinctive opening that explains the offer and shows the typing
   experience. Make the actual product or a faithful demonstration a central
   visual element.
3. A short explanation of how practice works, based on real product behavior.
4. A few benefits or features supported by the project description. Give each
   enough room to communicate its value.
5. A final invitation to start, connected to the same real action.

The structure may change if the project content calls for it. Avoid a page
built from repeated rows of identical icon cards. Avoid nested cards, filler
statistics, fake social proof, and decorative sections that say nothing.

If the product has a working typing exercise that can sensibly appear on the
page, consider using it as the demonstration. Do not build a fake interactive
control or imply functionality that does not exist.

SURFACES, BORDERS, AND DEPTH

Use surfaces to establish hierarchy, not to wrap every paragraph in a box.

- Use a subtle 1px warm-stone border for outlined surfaces and separators.
- Use 12–16px corner radii for substantial cards or product previews.
- Use smaller, consistent radii for buttons and inputs.
- Reserve fully rounded pills for small controls where they fit.
- Choose either a border or a soft shadow as the main elevation cue for a
  surface. Avoid combining a visible border with a large, vague shadow.
- If a shadow is needed, give it a slight vertical offset and a soft blur.
  Example: 0 8px 24px rgba(48, 40, 32, 0.08).
- Avoid hard offset shadows, glow effects, glass panels, gradient text, and
  decorative colored bars along one side of cards.

A product preview may feel like a well-made object, but keep the interface
legible and functional. Do not imitate paper with noisy filters or texture
overlays that reduce readability.

IMAGERY AND ICONS

Prefer real screenshots or faithful product UI when available. They should
help visitors understand the experience, not serve as decoration.

If the direction needs illustration, use a properly made asset consistent with
the product. Do not assemble a fake hand-drawn scene from crude SVG shapes.
Do not use emoji or arbitrary Unicode symbols as an icon system. Use the
project's existing icons, a consistent installed icon set, or carefully drawn
SVG icons.

MOTION AND INTERACTION

Keep motion calm and purposeful. Use one considered moment, such as a subtle
reveal of the typing demonstration or a natural response to typing. Do not
animate every section on scroll.

Keep content visible by default. Use short, smooth transitions for controls.
Provide a reduced-motion alternative that removes nonessential movement.

Define clear hover, focus-visible, active, and disabled states. Handle loading,
empty, and error states wherever the page actually needs them. Errors should
name the problem and explain how to recover.

ACCESSIBILITY AND RESPONSIVENESS

Use semantic HTML, logical heading order, and descriptive links and buttons.
Make every interactive element usable by keyboard. Provide visible focus
indicators and appropriate accessible names.

Support narrow screens, large text, browser zoom, and long headings. Recompose
the layout for mobile rather than shrinking the desktop page. Avoid
horizontal overflow. Keep text readable and actions easy to reach.

Use the palette consistently for focus rings, text selection, caret color, and
other browser-visible details where appropriate.

IMPLEMENTATION AND REVIEW

Use the project's existing stack, components, and conventions. Do not add a
dependency for a small visual effect. Keep the implementation focused on this
page and its real requirements.

After building:

- Run checks relevant to the changed files.
- View the rendered page at desktop and mobile sizes.
- Check real copy, contrast, keyboard focus, responsive layout, and any
  interactive states.
- Fix visible problems before reporting completion.
- Report any remaining limitations or unavailable assets.
