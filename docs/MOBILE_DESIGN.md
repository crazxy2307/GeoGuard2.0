# Mobile design decisions

The screen answers: what safety information is available here, and what can I do next?
Real objects are incidents (category, severity 1–5, coordinates, verification, expiry), location (accuracy in metres and acquisition time), saved regional snapshots (radius in kilometres, bytes, update time), reports and emergency dispatch states. Counts come from stored/API objects; no synthetic incidents populate production. The user checks the map in brief outdoor sessions on a phone and reports an incident or opens emergency contacts.

The map and expandable nearby list dominate. The first finding is connection/data freshness, never an inference that an area is safe. Bottom destinations are Map, Alerts, SOS, Routes and Profile. Report is a separate reachable control. Existing menus retain analytics, AI, news, sharing and administrative functions. Sheets occupy one region at a time.

Design skill direction: Accent ladder, seed 589839419, existing palette/type retained. Preserve GeoGuard blue as a small action mark; flat opaque surfaces replace expensive blur on mobile; red only indicates emergency/danger. Brand and readable text remain visible; no dataset fixtures. On phones use 16px gutters, 44px controls, safe areas, bounded sheet scrolling and reduced-motion overrides. Daylight mode is a user-selected high-contrast surface treatment.


## Navigation correction — 2026-12-06

Routine sections now use a single opaque sliding drawer. The shared top row opens Map, Routes, Report, Safety, Settings and More directly. The normal header and mobile bottom navigation remain outside the drawer and clickable. More lists news, assistant, analytics, filters, sharing and account sections. Only one routine panel is active; switching sections replaces the previous one. On phones the drawer sits between the header and bottom navigation; desktop drawers leave the map alongside them. Wider analytics/admin views have bounded wider drawers.

These workspaces are non-modal regions with independent scrolling, an accessible close button and Escape support. They do not trap keyboard focus or dim/block the map. SOS confirmation, authentication and photo review remain actual modal tasks. Choosing a report location collapses the report into a compact instruction/Done strip; changing sections stops hidden location picking. Report component state and durable draft storage survive section changes. Leaving media preparation stops the recorder and releases the busy state.

The surfaces are solid in both themes. Shared opacity utilities are explicitly configured, replacing missing legacy utility values that had left menu backgrounds/borders inconsistent. Existing GeoGuard type/brand and Accent ladder direction are retained. Small settings labels were enlarged and switch hit areas are 44px without stretching their visible tracks.
