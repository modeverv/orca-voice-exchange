import { defineCheck } from 'orca/testing'

export default defineCheck({
  paired: {
    requests: {
      'voice.connections': {
        playbackMac: 'Listening Mac',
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
          { id: 'release-notes', title: 'Review release notes', detail: 'Northstar · main · Chat' },
          { id: 'check-toolbar', title: 'Check the toolbar layout', detail: 'Northstar · ui-check · Terminal' },
          { id: 'update-guide', title: 'Update the setup guide', detail: 'Trail Notes · docs · Chat' }
        ],
        truncated: false
      }
    }
  }
})
