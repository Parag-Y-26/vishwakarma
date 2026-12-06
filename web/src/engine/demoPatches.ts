import type { CanvasUpdate } from '@/types/scene';

/**
 * Metadata wrapper for interactive Phase 1 demo step playback.
 */
export interface DemoPatchStep {
  id: string;
  title: string;
  description: string;
  update: CanvasUpdate;
}

/**
 * 4-step interactive demo sequence verifying `switch_surface`, incremental `patch_scene`,
 * Pretext node sizing, ELK layout morphing (60fps springs), annotations, grouping, and `flyTo`.
 */
export const PHASE1_DEMO_STEPS: readonly DemoPatchStep[] = [
  {
    id: 'step-1-surface',
    title: '1. Initialize Ingestion Graph',
    description: 'Auto-selects the graph surface with core gateway, auth, and checkout nodes.',
    update: {
      action: 'switch_surface',
      surface: 'graph',
      reason: 'Visualize the distributed checkout ingestion pipeline',
      payload: {
        title: 'Distributed Checkout Pipeline',
        nodes: [
          {
            id: 'edge-gw',
            label: 'Edge API Gateway',
            subtitle: 'TLS termination · 12k req/s',
            kind: 'gateway',
            status: 'normal',
          },
          {
            id: 'auth-svc',
            label: 'Auth & Rate Limiter',
            subtitle: 'JWT verify · Token bucket',
            kind: 'service',
            status: 'normal',
          },
          {
            id: 'checkout-api',
            label: 'Checkout Orchestrator',
            subtitle: 'Idempotent order workflow',
            kind: 'service',
            status: 'active',
          },
        ],
        edges: [
          {
            id: 'e-gw-auth',
            source: 'edge-gw',
            target: 'auth-svc',
            label: 'HTTPS',
          },
          {
            id: 'e-auth-checkout',
            source: 'auth-svc',
            target: 'checkout-api',
            label: 'gRPC',
          },
        ],
        focusIds: ['edge-gw', 'checkout-api'],
      },
    },
  },
  {
    id: 'step-2-expand',
    title: '2. Add Async Bus & Primary DB',
    description: 'Incrementally attaches Kafka event streaming and the Orders Postgres writer.',
    update: {
      action: 'patch_scene',
      ops: [
        {
          op: 'add_node',
          node: {
            id: 'kafka-bus',
            label: 'Kafka Event Bus',
            subtitle: 'OrderPlaced · 8.4k msg/s',
            kind: 'queue',
            status: 'normal',
          },
        },
        {
          op: 'add_node',
          node: {
            id: 'orders-db',
            label: 'Orders Postgres Primary',
            subtitle: 'Single writer · 4.2k IOPS',
            kind: 'database',
            status: 'normal',
          },
        },
        {
          op: 'add_edge',
          edge: {
            id: 'e-checkout-kafka',
            source: 'checkout-api',
            target: 'kafka-bus',
            label: 'OrderPlaced',
          },
        },
        {
          op: 'add_edge',
          edge: {
            id: 'e-checkout-db',
            source: 'checkout-api',
            target: 'orders-db',
            label: 'ACID tx',
          },
        },
      ],
    },
  },
  {
    id: 'step-3-critique',
    title: '3. Flag Primary DB Bottleneck',
    description: 'Marks primary DB as warning, circles it with AI ink, and flies camera focus.',
    update: {
      action: 'patch_scene',
      ops: [
        {
          op: 'update_node',
          id: 'orders-db',
          changes: {
            status: 'warning',
            subtitle: 'Write lock saturation @ 94% IOPS',
          },
        },
        {
          op: 'add_annotation',
          id: 'ann-orders-db-bottleneck',
          targetId: 'orders-db',
          style: 'circle',
          note: 'Single primary write bottleneck under flash traffic',
          color: '#C05800',
        },
        {
          op: 'focus',
          nodeIds: ['orders-db'],
        },
      ],
    },
  },
  {
    id: 'step-4-mitigate',
    title: '4. Add Read Replica, Cache & Cluster Tier',
    description: 'Introduces read offload, hot cache, and clusters the Data Tier container.',
    update: {
      action: 'patch_scene',
      ops: [
        {
          op: 'add_node',
          node: {
            id: 'read-replica',
            label: 'Orders Read Replica',
            subtitle: 'Async WAL · Query offload',
            kind: 'database',
            status: 'done',
          },
        },
        {
          op: 'add_node',
          node: {
            id: 'redis-cache',
            label: 'Hot Inventory Cache',
            subtitle: 'Redis Cluster · <2ms p99',
            kind: 'cache',
            status: 'active',
          },
        },
        {
          op: 'add_edge',
          edge: {
            id: 'e-db-replica',
            source: 'orders-db',
            target: 'read-replica',
            label: 'WAL stream',
            dashed: true,
          },
        },
        {
          op: 'add_edge',
          edge: {
            id: 'e-checkout-redis',
            source: 'checkout-api',
            target: 'redis-cache',
            label: 'Read-through',
          },
        },
        {
          op: 'group_nodes',
          groupId: 'data-tier',
          label: 'Resilient Data Tier',
          nodeIds: ['orders-db', 'read-replica', 'redis-cache', 'kafka-bus'],
        },
      ],
    },
  },
];

/**
 * Raw 4-step `CanvasUpdate[]` sequence ready to feed into `sceneStore.applyCanvasUpdate`.
 */
export const PHASE1_DEMO_SEQUENCE: readonly CanvasUpdate[] = PHASE1_DEMO_STEPS.map(
  (step) => step.update,
);
