/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef4ff',
          100: '#d9e6ff',
          200: '#b3ccff',
          500: '#2f6df6',
          600: '#1f5ae0',
          700: '#1847b4',
          900: '#0f2a6b'
        }
      }
    }
  },
  plugins: []
}
