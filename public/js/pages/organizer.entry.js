// Entry point for /organizer.html. Kept out of the HTML because the
// Content-Security-Policy allows scripts only from this origin.

import { mountOrganizer } from './organizer.js';

mountOrganizer(document.getElementById('app'));
