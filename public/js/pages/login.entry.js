// Entry point for /login.html. Kept out of the HTML because the
// Content-Security-Policy allows scripts only from this origin.

import { mountLogin } from './login.js';

mountLogin(document.getElementById('app'));
