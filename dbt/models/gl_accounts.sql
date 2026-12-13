select account_code, account_name, account_type, normal_balance
from {{ ref('gl_accounts_seed') }}
