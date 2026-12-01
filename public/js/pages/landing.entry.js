// Entry point for the landing page at /.
//
// Kept in a file rather than inline in the HTML: the Content-Security-Policy
// allows scripts only from this origin, so an inline <script> is blocked. The fix
// is to move it, not to weaken the policy.
//
// The page itself is static HTML — a landing page that renders blank until a
// fetch resolves is worse than one that does not. Only the session strip is
// live, so a signed-in visitor sees their name instead of "Sign in".

import { mountSessionBar } from '../session.js';

mountSessionBar(document.getElementById('session'));
