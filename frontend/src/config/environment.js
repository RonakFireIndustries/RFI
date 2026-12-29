const isLocalhost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const isDevBuild = import.meta.env.DEV;

export const ENVIRONMENT = (isDevBuild || isLocalhost) ? 'development' : 'production';

const environments = {
  production: {
    API_URL: import.meta.env.VITE_API_URL || 'https://rfibackend.ronakfire.com',
    PUSHER_APP_KEY: import.meta.env.VITE_PUSHER_APP_KEY || 'c81c2da2537855f4f133',
    PUSHER_APP_CLUSTER: import.meta.env.VITE_PUSHER_APP_CLUSTER || 'ap2',
    GOOGLE_MAPS_API_KEY: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || 'AIzaSyBTvx-6baPhjsaJQb2VMnwqVG_J0DSv15o',
  },
  development: {
    // Use Vite's same-origin proxy in dev (see vite.config.js) to avoid CORS.
    // This also works when the dev server is opened from another office PC via LAN IP.
    // To bypass the proxy, set VITE_API_HOST in .env.local (read by services/api.js).
    API_URL: '',
    PUSHER_APP_KEY: import.meta.env.VITE_PUSHER_APP_KEY || 'c81c2da2537855f4f133',
    PUSHER_APP_CLUSTER: import.meta.env.VITE_PUSHER_APP_CLUSTER || 'ap2',
    GOOGLE_MAPS_API_KEY: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || 'AIzaSyBTvx-6baPhjsaJQb2VMnwqVG_J0DSv15o',
  },
};

export const config = environments[ENVIRONMENT] ?? environments.development;
