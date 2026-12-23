import { createContext, useContext } from 'react';

/** Whose documents the Docs screens are showing. A lead has the same screens on its own endpoints. */
export type DocScope = 'projects' | 'leads';

export const DocScopeContext = createContext<DocScope>('projects');
export const useDocScope = () => useContext(DocScopeContext);
