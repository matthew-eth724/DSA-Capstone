// Entry point for /checkin.html. Kept in a file because the Content-Security
// -Policy allows scripts only from this origin.

import { mountCheckin } from './checkin.js';

mountCheckin(document.getElementById('app'));
