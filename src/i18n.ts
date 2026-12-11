export type Lang = 'en' | 'te';

export type PageId =
  | 'home'
  | 'map'
  | 'requests'
  | 'supplies'
  | 'vehicles'
  | 'ai-team'
  | 'deliveries'
  | 'try-disaster'
  | 'ask-ai';

export const NAV_LABELS: Record<PageId, { en: string; te: string }> = {
  home: { en: 'Home', te: 'హోమ్' },
  map: { en: 'Live Map', te: 'లైవ్ మ్యాప్' },
  requests: { en: 'Help Requests', te: 'సహాయ అభ్యర్థనలు' },
  supplies: { en: 'Supplies', te: 'సరఫరాలు' },
  vehicles: { en: 'Vehicles', te: 'వాహనాలు' },
  'ai-team': { en: 'AI Team', te: 'AI బృందం' },
  deliveries: { en: 'Deliveries', te: 'డెలివరీలు' },
  'try-disaster': { en: 'Try a Disaster', te: 'విపత్తు డెమో' },
  'ask-ai': { en: 'Ask AI', te: 'AI ని అడగండి' },
};

export const UI_COPY = {
  tagline: {
    en: 'Intelligence That Delivers Hope.',
    te: 'ఆశను అందించే మేధస్సు.',
  },
  homeIntro: {
    en: 'Coordinate emergency requests, warehouse supplies, authorized fleet tracking, and safe delivery routes in real time.',
    te: 'అత్యవసర అభ్యర్థనలు, గిడ్డంగి సరఫరాలు, వాహన ట్రాకింగ్ మరియు సురక్షిత మార్గాలను తక్షణమే సమన్వయం చేయండి.',
  },
  startDemo: { en: 'Start Demo', te: 'డెమో ప్రారంభించండి' },
  requestHelp: { en: 'Request Help', te: 'సహాయం కోరండి' },
  planDeliveries: { en: 'Plan Deliveries', te: 'డెలివరీ ప్లాన్ చేయండి' },
  summaryLabels: {
    areasNeedingHelp: { en: 'Areas Needing Help', te: 'సహాయం అవసరమైన ప్రాంతాలు' },
    peopleAffected: { en: 'People Affected', te: 'బాధిత ప్రజలు' },
    urgentRequests: { en: 'Urgent Requests', te: 'అత్యవసర అభ్యర్థనలు' },
    availableSupplies: { en: 'Available Supplies', te: 'అందుబాటులో ఉన్న సరఫరాలు' },
    availableVehicles: { en: 'Available Vehicles', te: 'అందుబాటులో ఉన్న వాహనాలు' },
    deliveriesOnTheWay: { en: 'Deliveries on the Way', te: 'మార్గంలో ఉన్న డెలివరీలు' },
    completedDeliveries: { en: 'Completed Deliveries', te: 'పూర్తయిన డెలివరీలు' },
    weatherWarnings: { en: 'Weather Warnings', te: 'వాతావరణ హెచ్చరికలు' },
  },
};
