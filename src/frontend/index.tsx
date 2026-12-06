import React from 'react';
import ForgeReconciler, { Box, Inline, Spinner, Text, useProductContext } from '@forge/react';
import { BannerMacro } from './BannerMacro';
import { BylineWorkbench } from './BylineWorkbench';
import { SpaceDashboard } from './SpaceDashboard';

const RootApp: React.FC = () => {
  const context = useProductContext();

  if (!context) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Initializing SOP Compliance Ledger...</Text>
        </Inline>
      </Box>
    );
  }

  const moduleKey = context.moduleKey ?? '';

  if (moduleKey === 'sop-compliance-space') {
    return <SpaceDashboard />;
  }

  if (moduleKey === 'sop-compliance-banner') {
    return <BannerMacro />;
  }

  return <BylineWorkbench />;
};

ForgeReconciler.render(
  <React.StrictMode>
    <RootApp />
  </React.StrictMode>
);
