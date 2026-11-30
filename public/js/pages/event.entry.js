// Entry point for /event.html.
//
// Kept in a file rather than inline in the HTML: the Content-Security-Policy
// allows scripts only from this origin, so an inline <script> is blocked.

import { mountEvent } from './event.js';
import { mountSessionBar } from '../session.js';

mountSessionBar(document.getElementById('session'));
mountEvent(document.getElementById('app'));
