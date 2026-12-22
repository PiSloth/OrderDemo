import React from 'react';
import MeetingWorkspace from '../../../Components/AI/Meetings/MeetingWorkspace';

export default function Show({
    recordings = null,
    recording = null,
    recorderConfig = {},
    transcriptionEnabled = true,
    transcriptionModel = 'gemini-3.5-flash-lite',
}) {
    return (
        <MeetingWorkspace
            initialRecordings={recordings}
            initialRecording={recording}
            recorderConfig={recorderConfig}
            transcriptionEnabled={transcriptionEnabled}
            transcriptionModel={transcriptionModel}
        />
    );
}
