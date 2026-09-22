import React, { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';

export default function ThemeToggle() {
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('theme');
    // Padrão volta a ser claro — só fica escuro se o usuário escolher
    // explicitamente pelo botão.
    // Padrão é o modo verde (escuro) — só fica claro se o usuário
    // escolher explicitamente pelo botão.
    return saved !== 'light';
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [isDark]);

  return (
    <button
      onClick={() => setIsDark(!isDark)}
      // Tamanho fixo + grid place-items-center: com `p-2` sozinho o
      // ícone ficava deslocado dentro do botão, porque o sol e a lua do
      // lucide têm caixas de desenho de larguras diferentes e o botão se
      // ajustava a cada troca. Agora a caixa é sempre a mesma e o
      // símbolo fica no centro exato nos dois modos.
      className="w-9 h-9 grid place-items-center rounded-xl leading-none transition-all duration-200 hover:scale-105 active:scale-95"
      aria-label={isDark ? 'Mudar para o modo claro' : 'Mudar para o modo escuro'}
      style={{
        backgroundColor: isDark ? '#2d2d2d' : '#f0f0f0',
        border: `1px solid ${isDark ? '#444' : '#ddd'}`,
        color: isDark ? '#ffffff' : '#000000'
      }}
      title={isDark ? 'Modo claro' : 'Modo escuro'}
    >
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}