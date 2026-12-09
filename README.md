# Adega Stock — starter de implementação

Base inicial independente para controle de estoque de uma adega.

## Incluído
- Next.js + TypeScript, interface mobile-first.
- PWA metadata inicial.
- Leitor de código de barras pela câmera com `@zxing/browser`.
- Consulta de produto pelo código via RPC do Supabase.
- Tela de entrada/saída com caixas e unidades avulsas.
- Registro de custo de compra por embalagem.
- Migração SQL com produtos, embalagens, estoque, movimentações e reservas.
- RPC transacional para registrar entrada/saída e atualizar custo médio ponderado.

## Ainda não conectado
Este pacote não está ligado a um projeto Supabase, não tem credenciais, não possui deploy e não deve ser considerado pronto para produção. A consulta externa (Open Food Facts/GS1), cadastro manual de produto, autenticação/tela de login, fluxo de pedidos e PWA offline serão implementados nas próximas etapas.

## Requisitos
- Node.js 20.9+
- Projeto Supabase dedicado à adega
- HTTPS para acesso à câmera em produção

## Rodar localmente
1. `npm install`
2. Copie `.env.example` para `.env.local` e preencha URL e publishable key do projeto Supabase.
3. Aplique `supabase/migrations/0001_adega_inventory.sql` em um projeto NOVO e dedicado.
4. Configure o usuário administrador com `app_metadata.role = "admin"` pelo Supabase Auth Admin (nunca use `user_metadata` para autorização).
5. `npm run dev`

## Observações de modelagem
- O estoque é armazenado na unidade-base (ex.: garrafa).
- `product_packagings.units_per_package` define a conversão de caixa/fardo para unidade.
- Cada item de movimentação guarda o fator de conversão usado na época, preservando o histórico.
- O custo médio ponderado é recalculado em entradas.
- A função transacional rejeita saídas maiores que o estoque físico.
- O fluxo de pedidos/reservas precisa ser implementado antes de habilitar vendas reais.
- A tabela `stock_reservations` é a base para a próxima etapa; ainda não há RPCs de reservar, liberar e efetivar pedido.

## Próximas entregas
1. Login de administrador e proteção de rotas.
2. Cadastro/edição de produtos e embalagens (EAN da unidade e da caixa).
3. Consulta externa de código desconhecido + confirmação/cadastro manual.
4. Fluxo de inventário e histórico detalhado.
5. RPCs de reserva/liberação/baixa idempotentes integradas a pedidos.
6. Testes automatizados, auditoria RLS e deploy.
