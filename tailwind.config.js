import defaultTheme from "tailwindcss/defaultTheme";
import forms from "@tailwindcss/forms";
import typography from "@tailwindcss/typography";
import ratio from "@tailwindcss/aspect-ratio";

// const plugin = require('tailwindcss/plugin');

/** @type {import('tailwindcss').Config} */
export default {
    presets: [require("./vendor/wireui/wireui/tailwind.config.js")],
    content: [
        "./vendor/laravel/framework/src/Illuminate/Pagination/resources/views/*.blade.php",
        "./storage/framework/views/*.php",
        "./resources/views/*.blade.php",
        "./resources/views/**/*.blade.php",
        "./resources/**/*.blade.php",
        "./resources/views/livewire/orders/**/*.blade.php",
        "./vendor/wireui/wireui/src/*.php",
        "./vendor/wireui/wireui/ts/**/*.ts",
        "./vendor/wireui/wireui/src/WireUi/**/*.php",
        "./vendor/wireui/wireui/src/Components/**/*.php",
        "./node_modules/flowbite/**/*.js",
        "./resources/**/*.js",
        "./resources/**/*.{js,jsx,ts,tsx}",
        "./resources/**/*.vue",
        "./app/Filament/**/*.php",
        "./vendor/filament/**/*.blade.php",
    ],

    theme: {
        extend: {
            fontFamily: {
                sans: ["Figtree", ...defaultTheme.fontFamily.sans],
            },
        },
    },

    plugins: [
        forms,
        typography,
        require("@tailwindcss/aspect-ratio"),
        require("flowbite/plugin")({
            charts: true,
        }),
    ],
};
