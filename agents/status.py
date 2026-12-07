"""Single source of truth for every workflow state string.

Templates compare against these same values; keep them in sync.
"""

ORDER_QUEUED = "queued"
ORDER_BLOCKED = "blocked"
ORDER_ASSIGNED = "assigned"
ORDER_DELIVERED = "delivered"
ORDER_CANCELLED = "cancelled"

TRUCK_IDLE = "idle"
TRUCK_EN_ROUTE = "en-route"

DISPATCH_ASSIGNED = "assigned"
DISPATCH_EN_ROUTE = "en-route"
DISPATCH_DELIVERED = "delivered"

SEVERE = "severe"
MODERATE = "moderate"
MILD = "mild"
