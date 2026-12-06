import { Fragment, useMemo } from "react";
import type { NestApp } from "../../core/nest/model";
import { pipeline, routeLabel } from "../../core/nest/scene";
import { Step } from "./components";

// The request view: what one request to a route runs through, in the order Nest
// runs it, and where each step was bound.

export function RequestPanel({ app, controllerId, index, onClose }: { app: NestApp; controllerId: string; index: number; onClose: () => void }) {
  const found = useMemo(() => {
    for (const m of app.modules) {
      for (const c of m.controllers) {
        const route = c.routes[index];
        if (`controller:${m.name}.${c.name}` === controllerId && route) return { controller: c, route, ...pipeline(app, c, route) };
      }
    }
    return null;
  }, [app, controllerId, index]);
  if (!found) return null;
  return (
    <section className="nest-request" aria-label="Request view">
      <header>
        <div>
          <h2>Request view: {routeLabel(found.controller, found.route)}</h2>
          <p>
            {found.controller.name}.{found.route.handler}(): what one request passes through, in order, and where each step was bound.
          </p>
        </div>
        <button type="button" className="nest-button" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="nest-pipeline">
        {found.steps.map((step, i) => (
          <Fragment key={`${step.type}:${step.name}:${step.note ?? ""}:${i}`}>
            {i > 0 && (
              <svg className="nest-flow-arrow" width="32" height="12" viewBox="0 0 32 12" aria-hidden="true">
                <path d="M0,6 H30" markerEnd="url(#nest-arrow-flow)" />
              </svg>
            )}
            <Step step={step} />
          </Fragment>
        ))}
      </div>
      {found.onException.length > 0 && (
        <div className="nest-pipeline nest-on-exception">
          {found.onException.map((step, i) => (
            <Step key={`${step.name}:${i}`} step={step} />
          ))}
          <span className="nest-small">Runs only when a step above throws.</span>
        </div>
      )}
    </section>
  );
}
