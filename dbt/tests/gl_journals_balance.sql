select journals.journal_id
from {{ ref('gl_journals') }} as journals
left join {{ ref('gl_journal_lines_seed') }} as lines on lines.journal_id = journals.journal_id
group by journals.journal_id
having count(lines.line_id) < 2
    or sum(lines.debit_cents) <> sum(lines.credit_cents)
