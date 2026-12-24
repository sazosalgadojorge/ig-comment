import React from 'react';
import { createRoot } from 'react-dom/client';
import Gate from './Gate.jsx';
import { normalizeAddress } from './nav.js';
import './index.css';

normalizeAddress();
createRoot(document.getElementById('root')).render(<Gate />);
