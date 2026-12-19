// Trip Pocket — Runtime Google Maps Platform Configuration Endpoint
// Reads GOOGLE_MAPS_API_KEY from Vercel Environment Variables so keys are never hardcoded in source code.

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || '';
  return res.status(200).json({
    ok: true,
    hasEnvKey: Boolean(apiKey),
    googleMapsApiKey: apiKey
  });
}
