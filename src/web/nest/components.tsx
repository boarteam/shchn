import { memo } from "react";
import type { GraphModule } from "../../core/nest/graph";
import type { InstanceNode, PipelineStep, Scope } from "../../core/nest/scene";
import { Icon, type IconName } from "./icons";
import { DIM, instancesIn } from "./sizes";

// The components of the NestJS design system, with the names, variants and
// properties they have in Figma. Each takes the instance the mapping produced
// (src/core/nest/scene.ts), so what Figma draws and what the viewer draws come
// from the same description. Colours come from tokens.css; sizes agree with sizes.ts.

/** The colour family and icon of each enhancer and step type. */
const FAMILY: Record<string, { family: string; icon: IconName; label?: string }> = {
  Middleware: { family: "middleware", icon: "Middleware" },
  Guard: { family: "guard", icon: "Guard" },
  Interceptor: { family: "interceptor", icon: "Interceptor" },
  Pipe: { family: "pipe", icon: "Pipe" },
  Filter: { family: "filter", icon: "Filter", label: "Exception filter" },
  Handler: { family: "controller", icon: "Handler" },
};
const familyOf = (type: string | undefined) => FAMILY[type ?? ""] ?? { family: "middleware", icon: "Middleware" as IconName };

/** Badge: an enhancer bound to a route or a controller. */
export const Badge = memo(function Badge({ node }: { node: InstanceNode }) {
  const { family, icon } = familyOf(node.variant?.Type);
  return (
    <span className="nest-badge" data-family={family} title={`${node.variant?.Type}: ${node.text?.Label}`}>
      <Icon name={icon} size={12} />
      <span>{node.text?.Label}</span>
    </span>
  );
});

const Badges = ({ nodes }: { nodes: InstanceNode[] }) =>
  nodes.length === 0 ? null : (
    <span className="nest-badges">
      {nodes.map((b, i) => (
        <Badge key={`${b.variant?.Type}:${b.text?.Label}:${i}`} node={b} />
      ))}
    </span>
  );

/** Route: one route of a controller. Clicking it asks for its request view. */
export const Route = memo(function Route({ node, active, onOpen }: { node: InstanceNode; active: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="nest-route" data-active={active} style={{ height: DIM.routeRow }} onClick={onOpen} title="Show what a request to this route runs through">
      <span className="nest-method">{node.variant?.Method}</span>
      <span className="nest-code">{node.text?.Path}</span>
      <span className="nest-code-small">{node.text?.Handler}</span>
      <Badges nodes={instancesIn(node.slots?.Enhancers)} />
    </button>
  );
});

/** Controller: folded it is its header with a count of routes; unfolded it lists them. */
export const Controller = memo(function Controller({
  node,
  open,
  activeRoute,
  onToggle,
  onRoute,
}: {
  node: InstanceNode;
  open: boolean;
  activeRoute: number | null;
  onToggle: () => void;
  onRoute: (index: number) => void;
}) {
  const routes = instancesIn(node.slots?.Routes);
  return (
    <div className="nest-controller" data-open={open}>
      <button type="button" className="nest-controller-header" style={{ height: DIM.controllerHeader }} onClick={onToggle} disabled={routes.length === 0}>
        <Icon name="Controller" />
        <span className="nest-name">{node.text?.Name}</span>
        <span className="nest-code-small">{node.text?.Path}</span>
        <Badges nodes={instancesIn(node.slots?.Enhancers)} />
        <span className="nest-spacer" />
        <span className="nest-small" title="Routes">
          {routes.length}
        </span>
        <Icon name="Chevron" size={12} className="nest-chevron" />
      </button>
      {open && (
        <div className="nest-routes">
          {routes.map((route, i) => (
            <Route key={`${route.variant?.Method} ${route.text?.Path} ${route.text?.Handler}`} node={route} active={activeRoute === i} onOpen={() => onRoute(i)} />
          ))}
        </div>
      )}
    </div>
  );
});

/** Provider: a class, a value, a factory or an alias. */
export const Provider = memo(function Provider({ node }: { node: InstanceNode }) {
  return (
    <div className="nest-provider" data-kind={node.variant?.Kind}>
      <Icon name="Provider" />
      <span className="nest-name">{node.text?.Name}</span>
      <span className="nest-tag">{node.variant?.Kind}</span>
    </div>
  );
});

/** Provider reference: a provider of another module, named with the module it comes from. */
export const ProviderReference = memo(function ProviderReference({ node, onJump }: { node: InstanceNode; onJump: () => void }) {
  return (
    <button type="button" className="nest-reference" onClick={onJump} title={`Go to ${node.text?.Module}`}>
      <Icon name="Provider" />
      <span className="nest-name">{node.text?.Name}</span>
      <span className="nest-source">
        <Icon name="Module" size={12} />
        <span>{node.text?.Module}</span>
      </span>
    </button>
  );
});

/** The header of a Module. A folded module is only this, with counts of what is inside. */
export const ModuleHeader = memo(function ModuleHeader({ module, open, onToggle }: { module: GraphModule; open: boolean; onToggle: () => void }) {
  const type = module.node.variant?.Type ?? "Standard";
  const empty = module.members.length === 0;
  return (
    <button type="button" className="nest-module-header" style={{ height: DIM.moduleHeader }} onClick={onToggle} title={empty ? "Nothing inside in the model" : open ? "Fold" : "Unfold"}>
      <Icon name="Module" />
      <span className="nest-name">{module.name}</span>
      {type !== "Standard" && <span className="nest-tag nest-tag-outline">{type}</span>}
      <span className="nest-spacer" />
      {module.counts.controllers > 0 && (
        <span className="nest-count" data-family="controller" title="Controllers">
          <Icon name="Controller" size={12} />
          {module.counts.controllers}
        </span>
      )}
      {module.counts.providers > 0 && (
        <span className="nest-count" data-family="provider" title="Providers">
          <Icon name="Provider" size={12} />
          {module.counts.providers}
        </span>
      )}
      {!empty && <Icon name="Chevron" size={12} className="nest-chevron" />}
    </button>
  );
});

/** Scope tag: where a step was bound. */
export const ScopeTag = ({ scope }: { scope: Scope }) => (
  <span className="nest-scope" data-scope={scope}>
    {scope}
  </span>
);

/** Step: one step of a request's pipeline. */
export const Step = memo(function Step({ step }: { step: PipelineStep }) {
  const { family, icon, label } = familyOf(step.type);
  return (
    <div className="nest-step" data-family={family}>
      <div className="nest-step-kind">
        <Icon name={icon} />
        <span>{label ?? step.type}</span>
      </div>
      <div className="nest-code nest-step-name" title={step.name}>
        {step.name}
      </div>
      <div className="nest-step-binding">
        <ScopeTag scope={step.scope} />
        {step.note && <span className="nest-small">{step.note}</span>}
      </div>
    </div>
  );
});
