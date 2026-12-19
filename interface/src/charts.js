import { Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend } from 'chart.js';
import { fmtGrade } from './ui.js';

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);
// Mesma família tipográfica da interface (Manrope, self-hosted).
Chart.defaults.font.family = "'Manrope Variable', 'Segoe UI', system-ui, sans-serif";
Chart.defaults.font.size = 12;

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * Gráfico de barras com escala fixa de 0 a 10 (notas), cores do tema atual
 * (tokens --series-*, --text-*, --grid) e atualização ao trocar de tema.
 * series: [{ label, data, color: '--series-1' }]
 */
export function gradeBarChart(canvas, { labels, series, xTitle, yTitle = 'Nota', showLegend }) {
  const build = () => {
    const text = css('--text-secondary');
    const grid = css('--grid');
    const surface = css('--surface');
    return new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: series.map((s) => ({
          label: s.label,
          data: s.data,
          backgroundColor: css(s.color),
          borderColor: surface,     // 2px de "respiro" entre barras vizinhas
          borderWidth: { top: 0, left: 1, right: 1, bottom: 0 },
          borderRadius: { topLeft: 4, topRight: 4 },
          borderSkipped: 'bottom',
          maxBarThickness: 36,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 300 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            display: showLegend ?? series.length > 1,
            position: 'top',
            align: 'start',
            labels: { color: text, boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 2 },
          },
          tooltip: {
            backgroundColor: css('--tooltip-bg'),
            titleColor: css('--tooltip-text'),
            bodyColor: css('--tooltip-text'),
            padding: 10,
            callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmtGrade(ctx.parsed.y)}` },
          },
        },
        scales: {
          y: {
            min: 0, max: 10,
            ticks: { stepSize: 2, color: text },
            grid: { color: grid },
            border: { display: false },
            title: { display: Boolean(yTitle), text: yTitle, color: text },
          },
          x: {
            ticks: { color: text, autoSkip: true, maxRotation: 45, callback(v) { const l = this.getLabelForValue(v); return l.length > 18 ? `${l.slice(0, 17)}…` : l; } },
            grid: { display: false },
            title: { display: Boolean(xTitle), text: xTitle, color: text },
          },
        },
      },
    });
  };

  let chart = build();
  const onTheme = () => { chart.destroy(); chart = build(); };
  document.addEventListener('themechange', onTheme);
  const mq = matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', onTheme);
  return {
    destroy() {
      document.removeEventListener('themechange', onTheme);
      mq.removeEventListener('change', onTheme);
      chart.destroy();
    },
  };
}

/**
 * Colunas empilhadas de contagem (saídas por semestre: na lista × fora da lista).
 * A coluna escolhida ganha rótulo em negrito; clicar numa coluna chama onSelect(índice).
 * series: [{ label, data, color: '--series-1' }]
 */
export function stackedCountChart(canvas, { labels, series, selected, onSelect, yTitle }) {
  let sel = selected;
  const build = () => {
    const text = css('--text-secondary');
    const surface = css('--surface');
    return new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: series.map((s) => ({
          label: s.label,
          data: s.data,
          backgroundColor: css(s.color),
          borderColor: surface,            // 2px de respiro entre segmentos e colunas
          borderWidth: { top: 2, left: 1, right: 1, bottom: 0 },
          borderSkipped: 'bottom',
          borderRadius: 2,
          maxBarThickness: 32,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 300 },
        interaction: { mode: 'index', intersect: false },
        onClick: (_, els, chart) => {
          const x = chart.scales.x.getValueForPixel(_.x);
          const i = els[0]?.index ?? (Number.isInteger(x) ? x : null);
          if (i !== null && i >= 0 && onSelect) onSelect(i);
        },
        onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
        plugins: {
          legend: { display: true, position: 'top', align: 'start', labels: { color: text, boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 2 } },
          tooltip: {
            backgroundColor: css('--tooltip-bg'), titleColor: css('--tooltip-text'), bodyColor: css('--tooltip-text'), padding: 10,
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y}`,
              footer: (items) => {
                const t = items.reduce((s, it) => s + (it.parsed.y || 0), 0);
                return t ? `Total: ${t} · clique para detalhar` : '';
              },
            },
          },
        },
        scales: {
          x: {
            stacked: true, grid: { display: false },
            ticks: {
              color: (c) => (c.index === sel ? css('--text') : text),
              font: (c) => ({ weight: c.index === sel ? 'bold' : 'normal' }),
              maxRotation: 0, autoSkip: true,
            },
          },
          y: {
            stacked: true, beginAtZero: true, grid: { color: css('--grid') }, border: { display: false },
            ticks: { color: text, precision: 0 },
            title: { display: Boolean(yTitle), text: yTitle, color: text },
          },
        },
      },
    });
  };
  let chart = build();
  const onTheme = () => { chart.destroy(); chart = build(); };
  document.addEventListener('themechange', onTheme);
  const mq = matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', onTheme);
  return {
    select(i) { sel = i; chart.update('none'); },
    destroy() {
      document.removeEventListener('themechange', onTheme);
      mq.removeEventListener('change', onTheme);
      chart.destroy();
    },
  };
}
