-- Role restrita da aplicação (menor privilégio) para a tabela "Comment".
--
-- Executar UMA VEZ, como owner da tabela (conexão direta via
-- DATABASE_URL_UNPOOLED, nunca pelo pooler), ANTES de apontar o runtime
-- da aplicação para esta role.
--
-- Troque <senha-forte> por um segredo gerado (ex.: `openssl rand -base64 32`)
-- e atualize apenas a senha da DATABASE_URL correspondente. Nunca versione
-- a senha real neste arquivo.

CREATE ROLE app_user LOGIN PASSWORD '<senha-forte>';

GRANT CONNECT ON DATABASE neon_app TO app_user;
GRANT USAGE ON SCHEMA public TO app_user;

-- Apenas leitura/escrita de linhas. Sem DDL (CREATE/DROP/ALTER) de propósito:
-- migrations rodam sempre com a role dona da tabela (DATABASE_URL_UNPOOLED).
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Comment" TO app_user;
