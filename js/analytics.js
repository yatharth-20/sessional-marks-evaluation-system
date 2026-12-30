/**
 * Visual Analytics Module powered by Chart.js (with clean native Canvas fallback
 * when offline or when Chart.js CDN is unavailable).
 */
(function (root) {
  'use strict';

  const chartInstances = {};

  function destroyChart(canvasId) {
    if (chartInstances[canvasId]) {
      chartInstances[canvasId].destroy();
      delete chartInstances[canvasId];
    }
  }

  function hasChartJS() {
    return typeof root.Chart === 'function';
  }

  /**
   * Minimal native Canvas bar chart fallback so analytics remain visible offline.
   */
  function drawFallbackBars(canvas, labels, datasets, title) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const width = canvas.width = canvas.clientWidth || 480;
    const height = canvas.height = 250;
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 34, right: 20, bottom: 36, left: 42 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const allVals = datasets.flatMap(d => d.data);
    const maxVal = Math.max(1, ...allVals);

    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(title, pad.left, 20);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const y = pad.top + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();

      const labelVal = Math.round(maxVal * (1 - g / 4));
      ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(String(labelVal), 8, y + 4);
    }

    const groupW = plotW / labels.length;
    const barW = Math.max(8, (groupW * 0.72) / datasets.length);

    labels.forEach((lbl, idx) => {
      const groupX = pad.left + idx * groupW + groupW * 0.14;
      datasets.forEach((ds, dIdx) => {
        const val = ds.data[idx] || 0;
        const barH = (val / maxVal) * plotH;
        const x = groupX + dIdx * barW;
        const y = pad.top + plotH - barH;
        ctx.fillStyle = Array.isArray(ds.backgroundColor) ? ds.backgroundColor[idx] : ds.backgroundColor;
        ctx.fillRect(x, y, barW - 2, barH);
      });

      ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(lbl), pad.left + idx * groupW + groupW / 2, height - 14);
      ctx.textAlign = 'left';
    });
  }

  function drawFallbackScatter(canvas, points, title) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const width = canvas.width = canvas.clientWidth || 480;
    const height = canvas.height = 250;
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 34, right: 20, bottom: 36, left: 42 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(title, pad.left, 20);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.strokeRect(pad.left, pad.top, plotW, plotH);

    points.forEach(pt => {
      const x = pad.left + (Math.min(100, Math.max(0, pt.x)) / 100) * plotW;
      const y = pad.top + plotH - (Math.min(100, Math.max(0, pt.y)) / 100) * plotH;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = pt.upgraded ? '#34d399' : '#38bdf8';
      ctx.fill();
    });

    ctx.fillStyle = 'rgba(203, 213, 225, 0.8)';
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Attendance (%) →', pad.left + plotW / 2 - 42, height - 10);
  }

  function renderAnalytics(students, summary, canvasIds) {
    const gradeLabels = ['Grade 10', 'Grade 9', 'Grade 8', 'Grade 7', 'Grade 6', 'Grade 5', 'Grade F'];
    const gradeKeys = [10, 9, 8, 7, 6, 5, 'F'];

    const afterCounts = gradeKeys.map(k => summary.gradeDistribution[k] || 0);
    const beforeCounts = gradeKeys.map(k => summary.preBonusDistribution[k] || 0);
    const palette = [
      'rgba(52, 211, 153, 0.82)',
      'rgba(56, 189, 248, 0.82)',
      'rgba(129, 140, 248, 0.82)',
      'rgba(167, 139, 250, 0.82)',
      'rgba(251, 191, 36, 0.82)',
      'rgba(251, 146, 60, 0.82)',
      'rgba(248, 113, 113, 0.82)'
    ];

    const distCanvas = document.getElementById(canvasIds.distribution);
    const bonusCanvas = document.getElementById(canvasIds.bonusImpact);
    const trendCanvas = document.getElementById(canvasIds.trend);

    const commonChartOptions = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: '#e2e8f0', font: { family: "'Segoe UI', system-ui, sans-serif", size: 12 } }
        }
      },
      scales: {
        x: {
          ticks: { color: '#cbd5e1' },
          grid: { color: 'rgba(255, 255, 255, 0.08)' }
        },
        y: {
          beginAtZero: true,
          ticks: { color: '#cbd5e1', precision: 0 },
          grid: { color: 'rgba(255, 255, 255, 0.08)' }
        }
      }
    };

    // 1. Grade Distribution Chart
    if (distCanvas) {
      destroyChart(canvasIds.distribution);
      if (hasChartJS()) {
        chartInstances[canvasIds.distribution] = new root.Chart(distCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: gradeLabels,
            datasets: [{
              label: 'Students (Final Upgraded Grade)',
              data: afterCounts,
              backgroundColor: palette,
              borderRadius: 8,
              borderWidth: 0
            }]
          },
          options: commonChartOptions
        });
      } else {
        drawFallbackBars(
          distCanvas,
          ['10', '9', '8', '7', '6', '5', 'F'],
          [{ backgroundColor: palette, data: afterCounts }],
          'Final Grade Distribution'
        );
      }
    }

    // 2. Before vs. After Bonus Upgrade Comparison
    if (bonusCanvas) {
      destroyChart(canvasIds.bonusImpact);
      if (hasChartJS()) {
        chartInstances[canvasIds.bonusImpact] = new root.Chart(bonusCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: gradeLabels,
            datasets: [
              {
                label: 'Before Bonus',
                data: beforeCounts,
                backgroundColor: 'rgba(148, 163, 184, 0.55)',
                borderRadius: 6
              },
              {
                label: 'After Upgrade Bonus',
                data: afterCounts,
                backgroundColor: 'rgba(52, 211, 153, 0.85)',
                borderRadius: 6
              }
            ]
          },
          options: commonChartOptions
        });
      } else {
        drawFallbackBars(
          bonusCanvas,
          ['10', '9', '8', '7', '6', '5', 'F'],
          [
            { backgroundColor: 'rgba(148, 163, 184, 0.65)', data: beforeCounts },
            { backgroundColor: 'rgba(52, 211, 153, 0.85)', data: afterCounts }
          ],
          'Before vs. After Upgrade Bonus'
        );
      }
    }

    // 3. Attendance vs. Final Total Performance Trend (Scatter)
    if (trendCanvas) {
      destroyChart(canvasIds.trend);
      const standardPts = [];
      const upgradedPts = [];
      students.forEach(s => {
        const pt = {
          x: Number(s.attendance) || 0,
          y: Number(s.evaluation?.totalWithSessional) || 0,
          label: s.studentId,
          upgraded: Number(s.evaluation?.upgradeBonus) > 0
        };
        if (pt.upgraded) upgradedPts.push(pt);
        else standardPts.push(pt);
      });

      if (hasChartJS()) {
        chartInstances[canvasIds.trend] = new root.Chart(trendCanvas.getContext('2d'), {
          type: 'scatter',
          data: {
            datasets: [
              {
                label: 'Standard Evaluation',
                data: standardPts,
                backgroundColor: 'rgba(56, 189, 248, 0.85)',
                pointRadius: 5,
                pointHoverRadius: 7
              },
              {
                label: 'Bonus Upgraded',
                data: upgradedPts,
                backgroundColor: 'rgba(52, 211, 153, 0.92)',
                pointRadius: 6,
                pointHoverRadius: 8
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: '#e2e8f0' } },
              tooltip: {
                callbacks: {
                  label: ctx => {
                    const raw = ctx.raw || {};
                    return `${raw.label || 'Student'}: Attendance ${raw.x}%, Final ${raw.y}/100`;
                  }
                }
              }
            },
            scales: {
              x: {
                title: { display: true, text: 'Attendance (%)', color: '#cbd5e1' },
                min: 0,
                max: 100,
                ticks: { color: '#cbd5e1' },
                grid: { color: 'rgba(255, 255, 255, 0.08)' }
              },
              y: {
                title: { display: true, text: 'Final Marks (/100)', color: '#cbd5e1' },
                min: 0,
                max: 100,
                ticks: { color: '#cbd5e1' },
                grid: { color: 'rgba(255, 255, 255, 0.08)' }
              }
            }
          }
        });
      } else {
        drawFallbackScatter(trendCanvas, [...standardPts, ...upgradedPts], 'Attendance (%) vs. Final Total');
      }
    }
  }

  const AnalyticsModule = {
    renderAnalytics,
    destroyChart,
    hasChartJS
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AnalyticsModule;
  } else {
    root.SMES = root.SMES || {};
    root.SMES.Analytics = AnalyticsModule;
  }
})(typeof window !== 'undefined' ? window : globalThis);
