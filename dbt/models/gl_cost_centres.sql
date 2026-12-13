select cost_centre_code, cost_centre_name
from {{ ref('gl_cost_centres_seed') }}
