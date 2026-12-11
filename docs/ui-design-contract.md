# CampusLink UI design contract

These rules are mandatory for production Student, Club Leader, Officer and University Administrator interfaces.

## Controls and toolbars

- Use a compact search icon that expands into an input. Keep the input visible when search is the primary workflow, including live attendance.
- Use compact filter and sort icons with accessible popovers. Keep existing options, active selections and reset behaviour. Group search, filter, sort, refresh and settings in one compact toolbar when they serve the same list.
- Use the refresh icon for refresh or reload, the gear for settings, and plus or compose when creation is unambiguous. Use a history icon or clearly named history destination.
- Group secondary record actions in a three-dot menu. Use a back arrow with a concise label.
- Keep clear text on important or ambiguous actions, including Approve, Reject, Confirm, Save, Withdraw, Cancel Event, Start Event and Complete Event.
- Give icon-only controls accessible names, appropriate tooltips and keyboard support. Keep visible focus indicators.
- Keep ordinary listing filters inside popovers. Give actual form fields visible labels.

## Sizing and spacing

| Element | Size |
| --- | --- |
| Desktop icon control | 32–36px |
| Desktop standard button | Approximately 36px high |
| Desktop input | 36–40px high |
| Mobile touch target | At least 44 × 44px |
| Icon | 16–20px |
| Toolbar gap | 8px |
| Related form field gap | 12–16px |
| Normal card padding | 12–16px |
| Normal section spacing | 24px |
| Page heading | 24–28px |
| Section heading | 18–20px |
| Body text | 14–16px |
| Secondary text | 12–14px |
| Card radius | 8–12px |

Use shared tokens and components. Keep buttons content-width unless the mobile layout or operation requires full width. Prevent controls from stretching vertically to fill an unrelated grid row.

## Branding and colour

Preserve Candidate A branding and the Midnight Blue palette.

| Token | Light | Dark |
| --- | --- | --- |
| Background | `#F8FAFC` | `#0F172A` |
| Surface | `#FFFFFF` | `#111827` |
| Secondary surface | `#F1F5F9` | `#1E293B` |
| Primary | `#2563EB` | `#3B82F6` |
| Text | `#0F172A` | `#F8FAFC` |

Use green for successful outcomes, amber for pending decisions and warnings, red for rejected or cancelled outcomes, and neutral surfaces for routine statistics. Avoid pink or purple decorative surfaces, unapproved colours, unnecessary gradients and excessive shadows.

## Hierarchy and interaction

Use spacing, typography and surface differences for hierarchy. Avoid decorative rules, underlined active tabs, hover underlines on controls or linked records, unnecessary nested cards, routine status banners, browser-default control styling, excessive space, repeated text, database terminology and lengthy instructions. Preserve necessary warnings, calendar grids, meaningful boundaries, keyboard focus and normal prose-link affordances.

## Enforcement

Verify rendered production components in Light and Dark on desktop and mobile. Check computed colours, control sizing, hover behaviour, keyboard access, status styling and horizontal overflow. Add practical regression checks for recurring violations. A passing build, lint or functional suite does not establish UI acceptance.

Reuse approved shared patterns and correct conflicting CSS in scope. Track out-of-scope issues in the consolidated recovery checklist. Document any necessary in-scope deviation and obtain approval before treating the task as complete.
