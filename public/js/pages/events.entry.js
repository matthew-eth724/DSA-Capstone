// Entry point for /events.html, the browse page.
//
// Kept in a file rather than inline in the HTML: the Content-Security-Policy
// allows scripts only from this origin, so an inline <script> is blocked. The fix
// is to move it, not to weaken the policy.

import { mountHome } from './home.js';
import { mountSessionBar } from '../session.js';

mountSessionBar(document.getElementById('session'));
mountHome(document.getElementById('app'));
