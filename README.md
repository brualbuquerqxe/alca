# Alça

Roteiro, mapa, tickets e gastos da viagem em um só lugar. A Alça é um site instalável (PWA) que funciona no celular e **sem internet**. Não tem servidor, conta nem mensalidade: tudo fica salvo no seu aparelho.

## O que ele faz

- **Hoje:** o dia como uma linha, com paradas. Cada compromisso é uma parada, com horário, endereço e tickets. Toque na parada (ou em "Ir agora no Google Maps") para abrir o app do Google Maps já com o endereço. Toque em "Fui" e a parada fica verde.
- **Roteiro:** todos os dias da viagem. Dá para ver o que já foi feito e o que falta, e editar, mover de dia ou apagar qualquer parada.
- **Mapa:** marcadores marrons (a fazer) e verdes (visitado). Cada tipo tem seu símbolo: árvore para Mercado de Natal, cama (em marcador quadrado) para hospedagem, trem, garfo e faca, ingresso e monumento. Tocar no marcador da próxima parada abre o Google Maps.
- **Gastos:** por categoria, por dia e por moeda, com cotação para converter tudo para a moeda dos totais.
- **Ajustes:** importar planilha e calendário, backup, cotações e modo de deslocamento.

## Publicar no GitHub Pages (grátis)

1. Descompacte o `.zip`. Dentro da pasta `alca` está o `index.html`.
2. No GitHub, crie um repositório novo (por exemplo `alca`), público.
3. Clique em **Add file, Upload files** e arraste **o conteúdo** da pasta (o `index.html` precisa ficar na raiz do repositório, junto das pastas `js`, `css`, `fonts`, `icons` e `vendor`). Clique em **Commit changes**.
4. Vá em **Settings, Pages**. Em **Build and deployment**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`, e salve.
5. Espere um ou dois minutos. O endereço será `https://SEU-USUARIO.github.io/alca/`.

Se preferir usar o terminal:

```bash
git init && git add . && git commit -m "Alça"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/alca.git
git push -u origin main
```

> O app precisa ser aberto por `https://`. Abrir o `index.html` direto do computador (`file://`) não funciona.

## Instalar no celular

Abra o endereço no celular **uma vez com internet** (para o app ficar guardado) e instale:

- **iPhone (Safari):** Compartilhar, Adicionar à Tela de Início.
- **Android (Chrome):** menu, Instalar app.

Instalar também protege seus dados: o iOS pode limpar dados de sites que ficam muito tempo sem uso, mas não de apps instalados na tela inicial.

## Importar o que você já tem

**Planilha (CSV).** No Google Sheets: Arquivo, Fazer download, Valores separados por vírgula (.csv). Em Ajustes, toque em **Planilha (CSV)**. Baixe o **Modelo de planilha** para ver as colunas. Os nomes de coluna aceitos são:

| Coluna | Exemplos de cabeçalho |
|---|---|
| data (obrigatória) | data, dia |
| nome (obrigatória) | titulo, atração, nome, local |
| hora, término | hora, horário, fim, termino |
| tipo | tipo, categoria (o app também adivinha pelo nome: "Mercado de Natal", "Hostel", "Trem"…) |
| endereço | endereco, endereço |
| coordenadas | latitude e longitude |
| notas, link | notas, observações, link |
| custo | valor e moeda |
| saída (hospedagem) | saida, check-out |

Datas sem ano (como `15/12`) usam o ano mais provável. O app mostra um resumo para você conferir antes de importar e ignora paradas repetidas.

**Calendário (.ics).** No Google Agenda: Configurações, Importar e exportar, Exportar. Em Ajustes, toque em **Calendário (.ics)**. Eventos de vários dias viram hospedagem. Endereços do calendário vêm sem coordenadas: abra a parada e toque em **Localizar no mapa**.

## Como ficam as coordenadas de cada lugar

Em cada parada você pode: tocar em **Localizar no mapa** (busca o endereço no OpenStreetMap, precisa de internet), **Escolher no mapa** (toque no ponto certo) ou colar um **link completo do Google Maps** ou as coordenadas. Links curtos (`maps.app.goo.gl`) não funcionam: abra o link e copie o endereço da barra.

O botão de rota usa o **endereço digitado**; se não houver, usa as coordenadas.

## Offline, dados e backup

- O app e as telas funcionam sem internet. O mapa mostra os trechos que você já viu com internet; para ter uma cidade no mapa offline, abra o mapa dela uma vez com Wi-Fi e dê zoom nos bairros que importam.
- Tickets (PDF e fotos) ficam guardados no aparelho e abrem sem internet.
- **Não há sincronização entre aparelhos.** Use **Ajustes, Salvar backup** de vez em quando (o arquivo inclui os tickets) e guarde no e-mail ou na nuvem. **Restaurar backup** traz tudo de volta, inclusive em outro aparelho.

## Atualizar o app

Depois de editar qualquer arquivo e subir de novo no GitHub, aumente o número de `VERSION` no começo de `sw.js` (por exemplo `alca-v4`). Abra o app com internet e feche e abra de novo para a versão nova entrar.

## Estrutura

```
index.html            página única
css/                  estilos e fontes
js/app.js             telas, formulários e rotas
js/db.js              armazenamento local (IndexedDB)
js/import.js          importadores de CSV e .ics
js/map.js             mapa e marcadores
js/util.js, icons.js  funções e ícones
sw.js                 uso offline
vendor/leaflet/       biblioteca de mapas
```

## Créditos e licenças

Mapas © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright). Biblioteca [Leaflet](https://leafletjs.com) (BSD-2). Fonte Nunito (SIL Open Font License). O uso dos mapas do OpenStreetMap deve ser pessoal e leve, conforme a política de uso dos servidores de mapas deles.

Ao tocar em "Localizar no mapa", o endereço digitado é enviado ao serviço de busca do OpenStreetMap. Nada mais sai do seu aparelho.
