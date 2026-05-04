/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: [
    "property-overhand-cabbage.ngrok-free.dev",
    "192.168.43.168",
  ],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "ngrok-skip-browser-warning", value: "true" },
          { key: "bypass-tunnel-reminder", value: "true" },
        ],
      },
    ];
  },
};

export default nextConfig;
