select lines.line_id
from {{ ref('gl_journal_lines_seed') }} as lines
left join {{ ref('gl_journals') }} as journals on journals.journal_id = lines.journal_id
left join {{ ref('gl_accounts') }} as accounts on accounts.account_code = lines.account_code
left join {{ ref('gl_cost_centres') }} as centres on centres.cost_centre_code = lines.cost_centre_code
where journals.journal_id is null
   or accounts.account_code is null
   or centres.cost_centre_code is null
   or not (
       (lines.debit_cents > 0 and lines.credit_cents = 0)
       or (lines.debit_cents = 0 and lines.credit_cents > 0)
   )
