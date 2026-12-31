# Button

Runs an action or arms a tool. Use `cr-btn` with a verb label, or `cr-icon` for toolbar tools.

- One `primary` per surface. A toggled tool uses `aria-pressed="true"`, which gives the same ember fill: in this system ember means "on".
- Every `cr-icon` needs an `aria-label` and a `title` that includes its shortcut, such as "Cross-section (X)".
- `quiet` drops the fill for actions inside rows.
