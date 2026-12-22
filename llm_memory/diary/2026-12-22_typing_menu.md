# Typing menu

The initial Home change covered App.svelte and missed the icon menu in typing.ts. Both menus now put Home before Books and omit Intro. The typing menu opens SessionDialog.svelte for statistics. The popup links to the active chapter and all statistics, including before the first session.

Chrome verified Home from both menus, both statistics destinations and the first saved session. Three router tests and TypeScript passed.

The session popup had 24 px below the last row and 40 px at the sides on desktop. Chrome screenshots confirmed 40 px below the row after the fix. At 390 px viewport width, bottom padding stays at 24 px.
