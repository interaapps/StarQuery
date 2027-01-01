# Imports and exports

Use the table toolbar to import rows, the result toolbar to download data and the grid context menu to copy a selection. On narrow screens, open **More table tools**.

## Import rows

Open an editable SQL table with [write access](/reference/permissions#sql-access).

1. Choose **Import CSV or JSON** for a `.csv`, `.tsv` or `.json` file up to 5 MB. Alternatively, copy a rectangular selection from a spreadsheet and press **Cmd/Ctrl+V** in the grid.
2. Check **First row contains headers** and map each input column to a distinct destination. Choose **Skip** for unused columns. Read-only and masked fields are excluded from the available targets.
3. If the table has a primary key, **Skip duplicate keys in file and loaded page** ignores keys repeated in the import or already loaded in the grid. A duplicate on a different page can still cause a database error.
4. Choose **Add rows** to stage the records. Review the grid and choose **Save changes** to write them or **Discard** to cancel. Import adds rows. It never updates an existing row by matching a key.

Use batches of up to 10,000 rows and 500 columns. CSV accepts comma or semicolon separators. Pasted spreadsheets and TSV use tabs. Empty text fields in nullable columns become `NULL`.

For JSON, supply an array of objects with up to 500,000 cells in total. Use strings for large integer IDs. An omitted property stays unset, a JSON `null` is explicit and nested objects become JSON text.

```json
[
  { "sku": "CABLE-1", "name": "USB cable", "category": "accessories", "price": 9.5, "stock": 10 },
  { "sku": "CABLE-2", "name": "HDMI cable", "category": "accessories", "price": 12, "stock": 15 }
]
```

## Which rows are included?

| Action | Data included |
| --- | --- |
| SQL table **Export** | The loaded page with pending additions and edits, excluding rows marked for deletion. |
| SQL console **Export all** | All cached pages of the selected result. StarQuery fetches them without running the statement again. |
| **Copy as** | The selected cells only. |
| [Chart](/guide/tables-and-results#charts) **CSV** | The plotted values after grouping, aggregation and limits. **PNG** downloads the picture. |
| [Interface](/guide/interfaces#bind-data) export | The rows loaded by the component. |
| [Backup & restore](/guide/database-tools#backup-and-restore) | Selected database tables, independent of the current grid page and draft edits. |

If **Export all** reports an expired result, the [SQL snapshot](/guide/sql-editor#result-pages) is no longer available. Review the SQL before running it again. For a full filtered table export, writers can run a query for the required columns and export its result within the snapshot limit.

## Supported formats

Click **Export** for CSV or use the arrow to select a format.

| Format | Output |
| --- | --- |
| CSV | Quoted fields with a header row. Null values become empty fields. |
| JSON | An array of rows that preserves structured values supplied by the view. |
| SQL Inserts | One `INSERT` per row. Check the target table name, identifier quoting and value types before running. |
| XML | A `rows` document with a `row` element per record. Invalid field-name characters are normalized. |
| HTML Table | A table with escaped headers and cell text. |

Right-click a grid selection and choose **Copy as** for JSON, SQL, Markdown, HTML or **WHERE IN**. The last option takes one column, removes duplicates and handles `NULL` with `IS NULL`.

[Data masking](/guide/workspace#settings-and-privacy) applies to SQL result exports and clipboard copies. Hidden columns may still be exported. Backups contain unmasked data. Review the file before sharing.
