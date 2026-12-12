select requester_id, answer, notes, row_version from {{ source('workshape', 'policy_rows') }}
