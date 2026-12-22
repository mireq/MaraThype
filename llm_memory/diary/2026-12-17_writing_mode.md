# Writing mode setting

U16.3 adds the text setting `writingMode`. It defaults to continuous. The storage test covers pages and fragment. U6.6 owns the control. U16.4 and U16.5 own rendering.

Type checking and git diff --check passed. Settings tests passed 10 of 11. The unrelated palette check finds `--shadow-color` in CSS without a matching color setting.
