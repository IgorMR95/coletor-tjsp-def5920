/** @type {import('tailwindcss').Config} */
// Identidade "Lastro" (versão web): verde vivo, fundo branco, cantos bem arredondados, botões em pílula.
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}', '../src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'Segoe UI', 'Arial', 'sans-serif']
      },
      colors: {
        // "brand" é usado pelas telas compartilhadas com o app desktop: aqui vira o verde da marca
        brand: { 50: '#e9f9f0', 100: '#cdf1dc', 200: '#9fe3bb', 500: '#16b866', 600: '#11a65e', 700: '#0c8a4d', 900: '#0b4d2f' },
        tinta: '#16211b',
        menta: '#eefbf3'
      }
    }
  },
  plugins: []
}
