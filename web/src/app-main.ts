import { mount } from 'svelte';
import './app.css';
import Shell from './Shell.svelte';
import { lang } from './lib/i18n';

document.documentElement.lang = lang;
mount(Shell, { target: document.getElementById('app')! });
