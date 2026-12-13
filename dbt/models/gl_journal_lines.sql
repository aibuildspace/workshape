select
    lines.line_id,
    lines.journal_id,
    lines.account_code,
    lines.cost_centre_code,
    lines.debit_cents,
    lines.credit_cents,
    journals.posting_date,
    journals.posting_period,
    accounts.account_name,
    centres.cost_centre_name
from {{ ref('gl_journal_lines_seed') }} as lines
left join {{ ref('gl_journals') }} as journals on journals.journal_id = lines.journal_id
left join {{ ref('gl_accounts') }} as accounts on accounts.account_code = lines.account_code
left join {{ ref('gl_cost_centres') }} as centres on centres.cost_centre_code = lines.cost_centre_code
