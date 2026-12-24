// Joins the names of the styles that apply: classes(styles.button, isOpen && styles.open)
export const classes = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(' ') || undefined;
