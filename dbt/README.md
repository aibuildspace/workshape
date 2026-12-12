# Local dbt project

This project lets Workshape run dbt model and data tests on synthetic DuckDB data. It does not connect to an HR database. `meta.workshape_security` governs Workshape's table preview and edits, but does not create database-native row policies or masking in an external warehouse.

Install dbt Core and the DuckDB adapter in the Python environment used to start Workshape:

```sh
python3 -m pip install -r dbt/requirements.txt
```

Initialize the local source table and run the fixture directly:

```sh
python3 dbt/local_table.py dbt/data/workshape.duckdb init
dbt build --project-dir dbt --profiles-dir dbt
```

The function owner can edit `models/schema.yml` from **Administration → Table configuration**. Saves update the file and a revision record. If the file changes outside Workshape, the editor shows that version for review and requires a new save before running checks. The app accepts only built-in `not_null` and `unique` tests, and it does not let AI generate SQL or Jinja. To add a real local model, a developer must add a reviewed `models/<model_name>.sql` file; a YAML-only model cannot be built.

The app's **Run dbt build** uses the bundled local DuckDB file and a temporary target directory. The **Tables** grid reads that file. The table service applies row scope and column masks before searching, sorting, or returning up to 100 rows per page. Masked columns cannot be searched or sorted. It currently supports cell edits only on the synthetic `policy_fixture` source table. The saved `read_roles`, row filter, masks, `write_roles`, and optional `edit_columns` and `insert_roles` grants are enforced by the Workshape table service. `edit_columns` lists a column and the write roles allowed to edit it; a masked role cannot receive an edit grant. Existing YAML without `edit_columns` keeps the earlier `answer` and `notes` behavior. `insert_roles` grants a role the ability to create one own fixture row when it also has read access and a `requester_id` filter. Use `insert_roles: []` to deny inserts. When omitted, eligible `write_roles` can insert as in earlier policies. Open **Permissions → Table policies** to edit one model’s policy, draft fixture edit grants with checkboxes, or check access for an account. Review the effective access diff before applying the policy. Revision history can load an older policy as a draft against the current schema. AI permission suggestions are limited to one selected model's security metadata. AI model suggestions cannot change existing policies and give new models owner-only read access. Only an owner can review and save either draft. Changes remain in the local source table and are visible through the dbt view; rerun dbt build to rerun its data tests. If `dbt` is absent from the server's `PATH`, the run is recorded as unavailable. Access-policy checks are separate from dbt data tests.

In **Account access preview**, choose an existing account to see its effective read rule, visible row count, masked columns, insert availability, and editable columns. After **Review changes**, the preview displays current and proposed results side by side against the same local data snapshot. It returns aggregate counts and capability details and omits row values. If the model has yet to be built, it shows the policy rules and marks the counts unavailable.
