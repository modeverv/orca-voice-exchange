import { defineCheck } from 'orca/testing'

export default defineCheck({
  paired: {
    requests: {
      'voice.connections': {
        playbackMac: 'Listening Mac',
        autoInstructions: true,
        connections: [
          { id: 'local', name: 'This Mac' },
          { id: 'work', name: 'Work Mac' }
        ],
        environment: 'work',
        id: 'release-notes',
        status: { text: 'Voice On', target: { environment: 'work', id: 'release-notes' } }
      },
      'voice.sessions': {
        sessions: [
          { id: 'release-notes', kind: 'chat', title: 'Review release notes', detail: 'Northstar · main · Chat' },
          { id: 'check-toolbar', kind: 'terminal', title: 'Check the toolbar layout', detail: 'Northstar · ui-check · Terminal' },
          { id: 'update-guide', kind: 'chat', title: 'Update the setup guide', detail: 'Trail Notes · docs · Chat' }
        ],
        truncated: false
      }
    }
  }
})
