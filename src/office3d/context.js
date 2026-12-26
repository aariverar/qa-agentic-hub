import { createContext, useContext } from 'react';
import { themes } from './theme.js';

export const ThemeContext = createContext(themes.day);
export const useOfficeTheme = () => useContext(ThemeContext);
