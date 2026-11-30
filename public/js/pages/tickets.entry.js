// Entry point for /tickets.html. Kept out of the HTML because the
// Content-Security-Policy allows scripts only from this origin.

import { mountTickets } from './tickets.js';

mountTickets(document.getElementById('app'));
