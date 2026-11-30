module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        slate: { 950: '#030712', 900: '#0f172a', 850: '#1a202c' },
        emerald: { 500: '#10B981' },
        amber: { 500: '#F59E0B' },
      },
    },
  },
  plugins: [],
}
