import type { ComponentProps } from 'react';
import { ServicePage } from './parts';
import '../pages/field.css';

/** ServicePage plus the shared form styling (labels above fields, grids) that the older Service screens get from their own wrapper. */
export function FlowPage({ children, ...rest }: ComponentProps<typeof ServicePage>) {
  return <ServicePage {...rest}><div className="field-flow space-y-4">{children}</div></ServicePage>;
}
