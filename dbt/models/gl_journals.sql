select journal_id, posting_date, strftime(posting_date, '%Y-%m') as posting_period, description
from {{ ref('gl_journals_seed') }}
