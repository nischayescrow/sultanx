/**
 * Guardrails & Auto-Stop sheet (A/B Testing), seeded into
 * `ab_autostop_rules` on first read. Thresholds are text: the hourly/daily
 * monitor that evaluates them needs BigQuery (Maulik §65 M3).
 */
export const AB_AUTOSTOP_DEFAULTS: ReadonlyArray<{
  ruleId: string;
  metric: string;
  threshold: string;
  frequency: string;
  action: string;
  owner: string;
}> = [
  {
    ruleId: 'srm',
    metric: 'Sample ratio (SRM)',
    threshold: 'chi-sq p < 0.001',
    frequency: 'Daily · hourly first 48 h',
    action: 'Auto-pause + invalidate',
    owner: 'Data',
  },
  {
    ruleId: 'crash_free',
    metric: 'Crash-free sessions (MT-18)',
    threshold: '< 99.3% or −0.3 pt vs control',
    frequency: 'Hourly',
    action: 'Auto-stop',
    owner: 'Engineering',
  },
  {
    ruleId: 'quit_dc',
    metric: 'Quit / disconnect (MT-17)',
    threshold: '> +2 pt vs control',
    frequency: 'Hourly',
    action: 'Auto-pause',
    owner: 'Design',
  },
  {
    ruleId: 'rc_faucet',
    metric: 'RC faucet (MT-05)',
    threshold: 'Variant > model +25%',
    frequency: 'Daily',
    action: 'Auto-pause (economy tests)',
    owner: 'Economy owner',
  },
  {
    ruleId: 'd1_retention',
    metric: 'D1 retention',
    threshold: '−3 pt vs control at the 50% checkpoint',
    frequency: 'Checkpoints',
    action: 'Alert · human review within 24 h',
    owner: 'Product',
  },
  {
    ruleId: 'revenue_exposed',
    metric: 'Revenue per exposed',
    threshold: '−10% vs control (winsorized) alert · −20% pause',
    frequency: 'Checkpoints',
    action: 'Alert / pause',
    owner: 'Monetization',
  },
  {
    ruleId: 'notif_optout',
    metric: 'Notification opt-out (MT-19)',
    threshold: '> 0.5% campaign contribution',
    frequency: 'Daily',
    action: 'Pause notification variant',
    owner: 'LiveOps',
  },
  {
    ruleId: 'uninstall_24h',
    metric: 'Uninstall within 24 h of push',
    threshold: '> 0.1%',
    frequency: 'Daily',
    action: 'Auto-pause',
    owner: 'LiveOps',
  },
  {
    ruleId: 'exposure_volume',
    metric: 'Exposure volume',
    threshold: '< 50% of expected for 2 days',
    frequency: 'Daily',
    action: 'Alert (targeting bug suspect)',
    owner: 'Data',
  },
  {
    ruleId: 'support_spike',
    metric: 'Support tickets',
    threshold: '> 2× baseline on the tested surface',
    frequency: 'Daily',
    action: 'Alert · review',
    owner: 'Support + Product',
  },
];
