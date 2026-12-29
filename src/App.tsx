import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { PeriodProvider } from "@/contexts/PeriodContext";
import { AppLayout } from "@/components/AppLayout";
import { usePermissions } from "@/hooks/usePermissions";
import { useHomeRoute } from "@/hooks/useHomeRoute";
import { ShieldX } from "lucide-react";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import ResetPassword from "./pages/ResetPassword";
import PlaceholderPage from "./pages/PlaceholderPage";
import CashBanks from "./pages/CashBanks";
import Receivables from "./pages/Receivables";
import InventoryImport from "./pages/InventoryImport";
import FixedAssetsDashboard from "./pages/FixedAssetsDashboard";
import FixedAssetsReconciliation from "./pages/FixedAssetsReconciliation";
import FixedAssetsItems from "./pages/FixedAssetsItems";
import Closing from "./pages/Closing";
import ComprasNotasFiscais from "./pages/ComprasNotasFiscais";
import ComprasNotasServico from "./pages/ComprasNotasServico";
import ComprasNotasServicoLancar from "./pages/ComprasNotasServicoLancar";
import SuprimentosBoletos from "./pages/SuprimentosBoletos";
import Entidades from "./pages/Entidades";
import EntidadesUploadCodigos from "./pages/EntidadesUploadCodigos";
import Commodatum from "./pages/Commodatum";
import Taxes from "./pages/Taxes";

import Settings from "./pages/Settings";
import CostCenters from "./pages/settings/CostCenters";
import ClassesRecDesp from "./pages/settings/ClassesRecDesp";
import UsersSettings from "./pages/settings/Users";
import LideresCC from "./pages/settings/LideresCC";
import VendasNotasSaida from "./pages/VendasNotasSaida";
import ContratosLista from "./pages/ContratosLista";
import CreditCards from "./pages/CreditCards";
import CreditCardDetail from "./pages/CreditCardDetail";
import CreditCardInvoice from "./pages/CreditCardInvoice";
import Projetos from "./pages/Projetos";
import ProjetoRequisicoes from "./pages/ProjetoRequisicoes";
import ContasPagar from "./pages/ContasPagar";
import ContasPagarDashboard from "./pages/ContasPagarDashboard";
import ConfigSyncJobs from "./pages/ConfigSyncJobs";
import SuprimentosRequisicoes from "./pages/SuprimentosRequisicoes";
import SuprimentosRequisicaoNova from "./pages/SuprimentosRequisicaoNova";
import SuprimentosRequisicaoDetalhe from "./pages/SuprimentosRequisicaoDetalhe";
import SuprimentosAprovacoes from "./pages/SuprimentosAprovacoes";
import SuprimentosPedidos from "./pages/SuprimentosPedidos";
import SuprimentosPedidoNovo from "./pages/SuprimentosPedidoNovo";
import SuprimentosPedidoDetalhe from "./pages/SuprimentosPedidoDetalhe";
import SuprimentosDashboard from "./pages/SuprimentosDashboard";
import SuprimentosCadastros from "./pages/SuprimentosCadastros";
import ReembolsoNovo from "./pages/intercompany/ReembolsoNovo";
import IntercompanyMaster from "./pages/intercompany/IntercompanyMaster";
import NovoReembolsoNF from "./pages/intercompany/NovoReembolsoNF";
import BulkEditProdutosCampos from "./pages/ferramentas/BulkEditProdutosCampos";
import BulkEditHistorico from "./pages/ferramentas/BulkEditHistorico";
import CronReqDashboard from "./pages/ferramentas/CronReqDashboard";
import CronDespesasDashboard from "./pages/ferramentas/CronDespesasDashboard";
import CronDocfinDashboard from "./pages/ferramentas/CronDocfinDashboard";
import CronIntercompanyDashboard from "./pages/ferramentas/CronIntercompanyDashboard";
import CronReqMatDashboard from "./pages/ferramentas/CronReqMatDashboard";
import CronEstoqueDashboard from "./pages/ferramentas/CronEstoqueDashboard";
import ProducaoOrdens from "./pages/ProducaoOrdens";
import ProducaoOrdemDetalhe from "./pages/ProducaoOrdemDetalhe";
import ProducaoRM from "./pages/ProducaoRM";
import ProducaoRMDetalhe from "./pages/ProducaoRMDetalhe";
import MovimentacaoSalas from "./pages/MovimentacaoSalas";
import RecebimentoFila from "./pages/RecebimentoFila";
import SuprimentosRastreio from "./pages/SuprimentosRastreio";
import RealizadoDespesas from "./pages/RealizadoDespesas";
import ConfigContasDespesas from "@/pages/despesas/ConfigContasDespesas";
import ReqBackfillDataAbertura from "./pages/ferramentas/ReqBackfillDataAbertura";
import CartaoLancamentos from "./pages/CartaoLancamentos";

import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }
  if (!session) return <Navigate to="/login" replace />;

  // ✅ NOVO: rede de segurança para must_change_password.
  // Cobre os casos não-cobertos pelo Login.tsx:
  //   - sessão persistente (user já logado quando admin marcou must_change_password=true)
  //   - acesso direto via URL ou bookmark
  //   - refresh da página antes de trocar senha
  // Como /reset-password está FORA do ProtectedRoute, não há loop.
  if (profile?.must_change_password === true) {
    return <Navigate to="/reset-password" replace />;
  }

  return <>{children}</>;
}

/**
 * Rota "/" inteligente: em vez de exigir permissão "dashboard" (que não existe
 * no catálogo), redireciona o user pra home apropriada do seu role.
 * - admin → renderiza o Dashboard
 * - outros roles → redirect pra home definida em useHomeRoute
 */
function HomeOrDashboard() {
  const { profile } = useAuth();
  const homeRoute = useHomeRoute();

  // Só admin vê o Dashboard. Demais são redirecionados.
  if (profile?.is_admin) {
    return <Dashboard />;
  }

  return <Navigate to={homeRoute} replace />;
}

function PermissionRoute({ permKey, children }: { permKey: string; children: React.ReactNode }) {
  const { hasAccess, loading } = usePermissions();

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!hasAccess(permKey)) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-muted-foreground">
        <ShieldX className="h-16 w-16" />
        <h2 className="text-xl font-semibold text-foreground">Acesso Restrito</h2>
        <p>Você não tem permissão para acessar este módulo.</p>
      </div>
    );
  }

  return <>{children}</>;
}

function AppRoutes() {
  return (
    <Routes>
      {/* Login NÃO usa mais PublicRoute envolvendo — o próprio Login.tsx
          detecta sessão ativa e redireciona via <Navigate> declarativo.
          Isso elimina a race condition do navigate() vs PublicRoute. */}
      <Route path="/login" element={<Login />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route
        element={
          <ProtectedRoute>
            <PeriodProvider>
              <AppLayout />
            </PeriodProvider>
          </ProtectedRoute>
        }
      >
        {/* ✅ Rota "/" usa HomeOrDashboard: admin vê Dashboard, demais são redirecionados */}
        <Route path="/" element={<HomeOrDashboard />} />
        <Route
          path="/cash"
          element={
            <PermissionRoute permKey="cash">
              <CashBanks />
            </PermissionRoute>
          }
        />
        <Route
          path="/receivables"
          element={
            <PermissionRoute permKey="receivables">
              <Receivables />
            </PermissionRoute>
          }
        />
        {/* Vendas › Notas de Saída (PLANO-VENDAS VND-7). Gate real: RPCs vendas_* (vendas.notas.access).
            /sales era a "Receita de Vendas" antiga (tabela sales_invoices, vazia): passa a abrir a tela nova. */}
        <Route path="/sales" element={<Navigate to="/vendas/notas" replace />} />
        <Route
          path="/vendas/notas"
          element={
            <PermissionRoute permKey="vendas.notas.access">
              <VendasNotasSaida />
            </PermissionRoute>
          }
        />
        {/* Contratos › Lista de Contratos (PLANO-CONTRATOS CT-6). Gate real: RPCs contratos_listar /
            contrato_detalhe (contratos.access, papel Gestor de Contratos). */}
        <Route path="/contratos" element={<Navigate to="/contratos/lista" replace />} />
        <Route
          path="/contratos/lista"
          element={
            <PermissionRoute permKey="contratos.access">
              <ContratosLista />
            </PermissionRoute>
          }
        />
        <Route
          path="/inventory/import"
          element={
            <PermissionRoute permKey="inventory">
              <InventoryImport />
            </PermissionRoute>
          }
        />
        <Route path="/fixed-assets" element={<Navigate to="/fixed-assets/dashboard" replace />} />
        <Route
          path="/fixed-assets/dashboard"
          element={
            <PermissionRoute permKey="fixed_assets">
              <FixedAssetsDashboard />
            </PermissionRoute>
          }
        />
        <Route
          path="/fixed-assets/reconciliation"
          element={
            <PermissionRoute permKey="fixed_assets">
              <FixedAssetsReconciliation />
            </PermissionRoute>
          }
        />
        <Route
          path="/fixed-assets/items"
          element={
            <PermissionRoute permKey="fixed_assets">
              <FixedAssetsItems />
            </PermissionRoute>
          }
        />
        <Route
          path="/commodatum"
          element={
            <PermissionRoute permKey="commodatum">
              <Commodatum />
            </PermissionRoute>
          }
        />
        {/* /email-nfe saiu em 10/11/2026 (PLANO-NFE NFE-S2): parada desde 14/05, tabela e anexos fechados para só admin. */}
        <Route
          path="/suprimentos/requisicoes"
          element={
            <PermissionRoute permKey="suprimentos_requisicoes">
              <SuprimentosRequisicoes />
            </PermissionRoute>
          }
        />
        <Route
          path="/suprimentos/requisicoes/nova"
          element={
            <PermissionRoute permKey="suprimentos_requisicoes">
              <SuprimentosRequisicaoNova />
            </PermissionRoute>
          }
        />
        <Route
          path="/suprimentos/requisicoes/:id"
          element={
            <PermissionRoute permKey="suprimentos_requisicoes">
              <SuprimentosRequisicaoDetalhe />
            </PermissionRoute>
          }
        />
        {/* Fila do líder (FASE 3). Rota FORA de /suprimentos/requisicoes/* de
            propósito: como irmã de ":id" ela dependeria do ranking do router para
            não ser lida como um id. O gate é o código RBAC direto — `hasAccess`
            reconhece a chave com ponto e consulta o RBAC (sem MENU_TO_PERMISSION). */}
        <Route
          path="/suprimentos/aprovacoes"
          element={
            <PermissionRoute permKey="compras.requisicoes.aprovar">
              <SuprimentosAprovacoes />
            </PermissionRoute>
          }
        />
        {/* Rastreio Requisição → Pagamento — admin ou papel visualizador_rastreio
            (compras.rastreio.access); o gate real é a RPC rastreio_compras_listar. */}
        <Route
          path="/suprimentos/rastreio"
          element={
            <PermissionRoute permKey="compras.rastreio.access">
              <SuprimentosRastreio />
            </PermissionRoute>
          }
        />
        <Route
          path="/suprimentos/dashboard"
          element={
            <PermissionRoute permKey="compras.pedidos.view_all">
              <SuprimentosDashboard />
            </PermissionRoute>
          }
        />
        <Route
          path="/suprimentos/pedidos"
          element={
            <PermissionRoute permKey="suprimentos_pedidos">
              <SuprimentosPedidos />
            </PermissionRoute>
          }
        />
        <Route
          path="/suprimentos/pedidos/novo"
          element={
            <PermissionRoute permKey="compras.pedidos.create">
              <SuprimentosPedidoNovo />
            </PermissionRoute>
          }
        />
        <Route
          path="/suprimentos/pedidos/:id"
          element={
            <PermissionRoute permKey="compras.pedidos.access">
              <SuprimentosPedidoDetalhe />
            </PermissionRoute>
          }
        />
        <Route
          path="/suprimentos/cadastros"
          element={
            <PermissionRoute permKey="compras.cadastros.sync">
              <SuprimentosCadastros />
            </PermissionRoute>
          }
        />

        <Route
          path="/producao/ordens"
          element={
            <PermissionRoute permKey="producao.access">
              <ProducaoOrdens />
            </PermissionRoute>
          }
        />
        <Route
          path="/producao/ordens/:id"
          element={
            <PermissionRoute permKey="producao.access">
              <ProducaoOrdemDetalhe />
            </PermissionRoute>
          }
        />

        {/* Requisições de Material — gate próprio (`producao.rm.access`), e não
            o gate de módulo: a RM tem permissões dedicadas no RBAC desde
            06/08/2026. O parâmetro do detalhe é o NÚMERO da RM no Alvo
            (a chave natural do espelho), não um uuid. */}
        <Route
          path="/producao/rm"
          element={
            <PermissionRoute permKey="producao.rm.access">
              <ProducaoRM />
            </PermissionRoute>
          }
        />
        <Route
          path="/producao/rm/:numero"
          element={
            <PermissionRoute permKey="producao.rm.access">
              <ProducaoRMDetalhe />
            </PermissionRoute>
          }
        />

        {/* Movimentação de Salas — módulo próprio (`salas.access`), não um
            sub-recurso de `producao.access`: o RBAC do módulo tem catálogo e
            papéis dedicados desde a FS1-6. O gate da rota é só o acesso ao
            módulo; o escopo por sala (vínculo em `prod_sala_usuarios`) é
            resolvido dentro da página, e cobrado de novo pela RPC ao gravar. */}
        <Route
          path="/salas"
          element={
            <PermissionRoute permKey="salas.access">
              <MovimentacaoSalas />
            </PermissionRoute>
          }
        />

        {/* Recebimento — fila de inspeção (REC-1.1). Admin-only: sem permissão
            nova no RBAC; o gate é a RLS de rec_laudos (_is_admin) e a própria
            página, que mostra "Acesso Restrito" a quem não for admin.
            Mesmo padrão das rotas de /despesas. */}
        <Route path="/recebimento/fila" element={<RecebimentoFila />} />

        {/* Gate RBAC (papel Analista Fiscal). Antes era a chave legada "compras", que
            ninguém além do admin tinha — a tela abria "Acesso Restrito" para todos. */}
        <Route
          path="/compras/notas-fiscais"
          element={
            <PermissionRoute permKey="compras.nfe.access">
              <ComprasNotasFiscais />
            </PermissionRoute>
          }
        />
        {/* NFS-e recebidas pelo ADN × Alvo (PLANO-NFSE NFSE-1.7). Gate real: RPCs nfse_recebidas_* */}
        <Route
          path="/compras/notas-servico"
          element={
            <PermissionRoute permKey="compras.nfse.access">
              <ComprasNotasServico />
            </PermissionRoute>
          }
        />
        {/* Boletos: linha digitável por parcela e entrega ao Cashflow (PLANO-NFSE NFSE-B6). Gate real: RPC boletos_painel */}
        <Route
          path="/suprimentos/boletos"
          element={
            <PermissionRoute permKey="compras.nfe.access">
              <SuprimentosBoletos />
            </PermissionRoute>
          }
        />
        {/* Lançar NFS-e em 7 passos (PLANO-NFSE NFSE-L2). Só confere; gate real: RPCs nfse_lancar_* */}
        <Route
          path="/compras/notas-servico/lancar"
          element={
            <PermissionRoute permKey="compras.nfse.access">
              <ComprasNotasServicoLancar />
            </PermissionRoute>
          }
        />
        <Route
          path="/entidades"
          element={
            <PermissionRoute permKey="entidades">
              <Entidades />
            </PermissionRoute>
          }
        />
        <Route
          path="/entidades/upload-codigos"
          element={
            <PermissionRoute permKey="entidades">
              <EntidadesUploadCodigos />
            </PermissionRoute>
          }
        />
        <Route
          path="/intercompany/master"
          element={
            <PermissionRoute permKey="intercompany">
              <IntercompanyMaster />
            </PermissionRoute>
          }
        />
        <Route
          path="/intercompany/reembolsos/novo"
          element={
            <PermissionRoute permKey="intercompany">
              <ReembolsoNovo />
            </PermissionRoute>
          }
        />
        <Route
          path="/intercompany/reembolsos-nf/novo"
          element={
            <PermissionRoute permKey="intercompany">
              <NovoReembolsoNF />
            </PermissionRoute>
          }
        />
        <Route
          path="/contas-a-pagar"
          element={
            <PermissionRoute permKey="contas_pagar">
              <ContasPagar />
            </PermissionRoute>
          }
        />
        <Route
          path="/contas-a-pagar/dashboard"
          element={
            <PermissionRoute permKey="contas_pagar">
              <ContasPagarDashboard />
            </PermissionRoute>
          }
        />
        <Route
          path="/loans"
          element={
            <PermissionRoute permKey="loans">
              <PlaceholderPage titleKey="nav.loans" />
            </PermissionRoute>
          }
        />
        <Route
          path="/taxes"
          element={
            <PermissionRoute permKey="taxes">
              <Taxes />
            </PermissionRoute>
          }
        />
        <Route path="/despesas/realizado" element={<RealizadoDespesas />} />
        <Route path="/despesas/config-contas" element={<ConfigContasDespesas />} />

        <Route
          path="/cartao"
          element={
            <PermissionRoute permKey="cartao.access">
              <CartaoLancamentos />
            </PermissionRoute>
          }
        />
        <Route
          path="/credit-cards"
          element={
            <PermissionRoute permKey="credit_cards">
              <CreditCards />
            </PermissionRoute>
          }
        />
        <Route
          path="/credit-cards/:cardId"
          element={
            <PermissionRoute permKey="credit_cards">
              <CreditCardDetail />
            </PermissionRoute>
          }
        />
        <Route
          path="/credit-cards/:cardId/invoices/:invoiceId"
          element={
            <PermissionRoute permKey="credit_cards">
              <CreditCardInvoice />
            </PermissionRoute>
          }
        />
        <Route
          path="/projetos"
          element={
            <PermissionRoute permKey="projetos">
              <Projetos />
            </PermissionRoute>
          }
        />
        <Route
          path="/projetos/:id"
          element={
            <PermissionRoute permKey="projetos">
              <ProjetoRequisicoes />
            </PermissionRoute>
          }
        />
        <Route
          path="/closing"
          element={
            <PermissionRoute permKey="closing">
              <Closing />
            </PermissionRoute>
          }
        />
        <Route
          path="/settings/api"
          element={
            <PermissionRoute permKey="settings">
              <Settings />
            </PermissionRoute>
          }
        />
        <Route
          path="/settings/cost-centers"
          element={
            <PermissionRoute permKey="settings">
              <CostCenters />
            </PermissionRoute>
          }
        />
        <Route
          path="/settings/classes-rec-desp"
          element={
            <PermissionRoute permKey="settings">
              <ClassesRecDesp />
            </PermissionRoute>
          }
        />
        <Route path="/settings/users" element={<UsersSettings />} />
        {/* Gate é interno (is_admin), como em /settings/users — ver LideresCC.tsx */}
        <Route path="/settings/lideres-cc" element={<LideresCC />} />
        <Route path="/configuracoes/sincronizacoes" element={<ConfigSyncJobs />} />
        <Route
          path="/ferramentas/bulk-edit/produtos-campos"
          element={
            <PermissionRoute permKey="ferramentas_bulk_edit_produtos_campos">
              <BulkEditProdutosCampos />
            </PermissionRoute>
          }
        />
        <Route
          path="/ferramentas/cron-req"
          element={
            <PermissionRoute permKey="ferramentas_cron_req">
              <CronReqDashboard />
            </PermissionRoute>
          }
        />
        <Route
          path="/ferramentas/cron-despesas"
          element={
            <PermissionRoute permKey="ferramentas_cron_req">
              <CronDespesasDashboard />
            </PermissionRoute>
          }
        />
        <Route
          path="/ferramentas/cron-docfin"
          element={
            <PermissionRoute permKey="ferramentas_cron_req">
              <CronDocfinDashboard />
            </PermissionRoute>
          }
        />

        {/* /ferramentas/cron-nfe saiu em 10/11/2026 (PLANO-NFE NFE-S2): o caminho por certificado foi desarmado. */}
        <Route
          path="/ferramentas/req-backfill-abertura"
          element={
            <PermissionRoute permKey="ferramentas_cron_req">
              <ReqBackfillDataAbertura />
            </PermissionRoute>
          }
        />
        <Route
          path="/ferramentas/cron-intercompany"
          element={
            <PermissionRoute permKey="ferramentas_cron_req">
              <CronIntercompanyDashboard />
            </PermissionRoute>
          }
        />
        {/* OP-2.6 — mesmo gate das outras cinco: `ferramentas_cron_req` é a
            menu_key que o `usePermissions` traduz para `ferramentas.cron.view`.
            Nenhuma rota de cron consta do `routePermMap` do AppSidebar (o menu
            é gateado no grupo Ferramentas, não item a item), então esta
            também não entra lá — molde preservado. */}
        <Route
          path="/ferramentas/cron-reqmat"
          element={
            <PermissionRoute permKey="ferramentas_cron_req">
              <CronReqMatDashboard />
            </PermissionRoute>
          }
        />
		        <Route
          path="/ferramentas/cron-estoque"
          element={
            <PermissionRoute permKey="ferramentas_cron_req">
              <CronEstoqueDashboard />
            </PermissionRoute>
          }
        />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <AuthProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </TooltipProvider>
        </AuthProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}
export default App;
