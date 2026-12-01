# Template Helpers

Helper functions available in templates rendered with `renderTemplate()`.

`renderLocal()` (templates next to a step) adds no helpers: its template sees only the data you pass. Pass any helper you need in that data.

## Available Helpers

| Helper | Purpose | Example Output |
|--------|---------|----------------|
| `formatDate(d, style)` | Date formatting (`short` or `long`) | `Jan 15, 2024` or `Monday, January 15, 2024` |
| `formatPercent(ratio)` | Percentage, one decimal | `85.5%` |
| `formatNumber(n)` | Number with grouping | `1,234` |

Each returns `N/A` for a missing value (`null` or `undefined`; `formatDate` also for any falsy value).

Currency formatting is not built in: pass a formatting function in the template data.

## Usage in Templates

```markdown
# Report for <%= formatDate(date, 'long') %>

| Date | Count |
|------|------:|
<% for (const row of data) { -%>
| <%= formatDate(row.date, 'short') %> | <%= formatNumber(row.count) %> |
<% } -%>
```

End every control-flow line (`for`, `if`, `} else {`, closing `}`) with `-%>`. With a plain `%>`, the line leaves an empty line in the output, and an empty line inside a markdown table ends the table.

## Related Notes

- [two-layer-templates.md](/docs/architecture/two-layer-templates.md)
