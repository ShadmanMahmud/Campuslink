# CampusLink brand identity

Candidate A, Open Curve, is the approved production mark. Stage 12B uses the exact reviewed SVG geometry and colors for the shared student, Club Management, and University Administration headers, authentication and its existing email confirmation states, and the browser favicon. The official administrator shield and academic-purpose graduation cap icons remain distinct. Use “Your campus. Connected.” in the authentication editorial panel.

The production SVGs live in `public/brand/` and the reusable wordmark and symbol live in `src/ui/CampusBrand.tsx`. The favicon has a Midnight Navy tile and the standalone marks switch between the approved Light and Dark artwork. The light and dark variants ship unchanged from Candidate A.

| Variation | Geometry |
| --- | --- |
| A · Open curve | Rounded C and inset L with a clear gap above and below the L stroke. |
| B · Cut corners | Chamfered C, slightly heavier stroke and a compact L. |
| C · Shared baseline | Rounded C joined to the L at the baseline. Each letter remains an independent SVG path. |

## Color and type

Use Midnight Navy `#101B35` as the brand ground. On light surfaces the mark uses Navy with Primary Blue `#2563EB`; on dark surfaces it uses White `#FFFFFF` with Light Brand Accent `#81B4FF`. The Navy favicon, app icon and launch screen use White and Brand Accent Blue `#609AFF`. The monochrome export uses Navy. The standalone wordmark uses Inter with a system fallback, adjusted tracking and 750 weight. “Your campus. Connected.” is optional supporting copy. The existing semantic colors and role indicators are independent of the brand palette.

## Preview and assets

Run `npm run dev:components` and open `http://localhost:5188/?view=brand`. Select a candidate and use the application selector to switch among workspace headers, login and registration, and icons and launch. Direct links accept `variation=a|b|c`, `surface=headers|auth|icons`, and `theme=light|dark`. The default preview uses the system color scheme. Workspace and authentication samples are static compositions. The administrator shield remains separate from the mark.

Archive files are in `dev/component-preview/public/brand/{a,b,c}/`. Each variation includes themed symbol and wordmark SVGs, a Navy monochrome SVG, favicon SVG, app icon SVG, 192/512/1024px PNG icons, and a static launch SVG. The compact mark uses the standalone symbol at navigation size. The app icon has an opaque square background and an inset mark for platform masking. Review mask behavior on actual devices before platform release. SVG wordmarks use live text, so the exact lettering depends on font availability.

The approved SVG identifies the C and L as `letter-c` and `letter-l` for independent animation work in Stage 12C. Production continues to use static assets.
