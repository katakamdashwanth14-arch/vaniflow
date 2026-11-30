/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        counter: {
          bg: "#020617",
          surface: "#0f172a",
          border: "#1e293b",
        },
      },
    },
  },
  plugins: [],
};
