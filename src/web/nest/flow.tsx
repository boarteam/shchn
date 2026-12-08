import { type EdgeProps, Handle, type NodeProps, Position } from "@xyflow/react";
import { createContext, memo, useContext } from "react";
import type { GraphMember, GraphModule } from "../../core/nest/graph";
import { Controller, ModuleHeader, Provider, ProviderReference } from "./components";
import type { Piece } from "./path";

// The design-system components as React Flow nodes, and the edge that follows
// the route the layout engine worked out.

export interface ViewActions {
  /** Folds or unfolds a module or a controller. */
  toggle(id: string): void;
  /** Opens the request view of a controller's route. */
  openRoute(controllerId: string, index: number): void;
  /** Goes to a module by name. */
  jump(moduleName: string): void;
}

export const Actions = createContext<ViewActions>({ toggle() {}, openRoute() {}, jump() {} });

export interface ModuleData extends Record<string, unknown> {
  module: GraphModule;
  open: boolean;
}

export interface MemberData extends Record<string, unknown> {
  member: GraphMember;
  open: boolean;
  /** The route whose request view is showing, if it is one of this controller's. */
  activeRoute: number | null;
}

// React Flow draws an edge only between handles. Ours are invisible: the route comes from the layout.
const Ends = () => (
  <>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </>
);

const ModuleNode = memo(function ModuleNode({ data }: NodeProps) {
  const { module, open } = data as ModuleData;
  const actions = useContext(Actions);
  return (
    <div className="nest-module" data-type={module.node.variant?.Type} data-open={open}>
      <Ends />
      <ModuleHeader module={module} open={open} onToggle={() => actions.toggle(module.id)} />
    </div>
  );
});

const ControllerNode = memo(function ControllerNode({ data }: NodeProps) {
  const { member, open, activeRoute } = data as MemberData;
  const actions = useContext(Actions);
  return (
    <>
      <Ends />
      <Controller node={member.node} open={open} activeRoute={activeRoute} onToggle={() => actions.toggle(member.id)} onRoute={(index) => actions.openRoute(member.id, index)} />
    </>
  );
});

const ProviderNode = memo(function ProviderNode({ data }: NodeProps) {
  return (
    <>
      <Ends />
      <Provider node={(data as MemberData).member.node} />
    </>
  );
});

const ReferenceNode = memo(function ReferenceNode({ data }: NodeProps) {
  const node = (data as MemberData).member.node;
  const actions = useContext(Actions);
  return (
    <>
      <Ends />
      <ProviderReference node={node} onJump={() => actions.jump(node.text?.Module ?? "")} />
    </>
  );
});

export const nodeTypes = { module: ModuleNode, controller: ControllerNode, provider: ProviderNode, reference: ReferenceNode };

export interface RoutedData extends Record<string, unknown> {
  /** The route, a piece per straight run and per corner (path.ts says why). */
  pieces: Piece[];
  arrow: string;
}

const RoutedEdge = memo(function RoutedEdge({ data }: EdgeProps) {
  const { pieces, arrow } = data as RoutedData;
  return (
    <>
      {pieces.map((piece, i) => (
        <path
          key={piece.d}
          className="react-flow__edge-path"
          d={piece.d}
          fill="none"
          style={piece.offset > 0 ? { strokeDashoffset: piece.offset } : undefined}
          markerEnd={i === pieces.length - 1 ? `url(#${arrow})` : undefined}
        />
      ))}
    </>
  );
});

export const edgeTypes = { routed: RoutedEdge };

/** The arrowheads, once per page. Their colours come from the tokens, so they follow the theme. */
export const Arrowheads = () => (
  <svg className="nest-defs" aria-hidden="true">
    <defs>
      <marker id="nest-arrow-injection" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M0,1 L10,5 L0,9 Z" />
      </marker>
      <marker id="nest-arrow-import" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M1,1 L9,5 L1,9" />
      </marker>
      <marker id="nest-arrow-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
        <path d="M0,1 L10,5 L0,9 Z" />
      </marker>
    </defs>
  </svg>
);
