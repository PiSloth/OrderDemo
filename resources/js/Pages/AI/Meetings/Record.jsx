import React from 'react';
import MeetingWorkspace from '../../../Components/AI/Meetings/MeetingWorkspace';

export default function Record({
    recordings = null,
    recorderConfig = {},
    transcriptionEnabled = true,
    transcriptionModel = 'gemini-3.5-flash-lite',
    recoverUuid = null,
}) {
    return (
        <MeetingWorkspace
            initialRecordings={recordings}
            initialRecording={null}
            recorderConfig={recorderConfig}
            transcriptionEnabled={transcriptionEnabled}
            transcriptionModel={transcriptionModel}
            recoverUuid={recoverUuid}
        />
    );
}
