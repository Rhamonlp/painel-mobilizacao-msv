# Painel de Mobilização – Projeto MSV (PAREX Engenharia)

Site estático (HTML/CSS/JS) publicado na Vercel. Os dados vêm do Supabase, alimentado pelo Apps Script da planilha de mobilização.

- `index.html`, `msv.css`: páginas e estilo
- `runtime.js`: login e carregamento do Supabase
- `calcs.js`: regras de cálculo (as mesmas usadas no relatório diário do Apps Script)
- `ui.js`: telas, tabelas, gráficos e exportação para Excel (`xlsx.js`)
- `config.js`: URL e chave pública (anon) do Supabase. A segurança é feita pelas regras de acesso (RLS) do banco.
