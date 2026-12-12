import React from 'react';
import { usePage, Link } from '@inertiajs/react';
import CreatePromoteActionModal from '../components/CreatePromoteActionModal';
import ItSatisfactionModal from '../components/IT/ItSatisfactionModal';
import EmployeeSkillMatrixModal from '../components/Training/EmployeeSkillMatrixModal';
import CreateTaskModal from '../Pages/Todo/Components/CreateTaskModal';
import AppAsideBar from '../components/navigation/AppAsideBar';

// Material UI Imports
import {
    AppBar,
    Toolbar,
    IconButton,
    Typography,
    Box,
    Avatar,
    Chip,
} from '@mui/material';

import { Menu, User as UserIcon } from 'lucide-react';

export default function AsideLayout({
    children,
    title,
    headerActions,
    hideTopNav = false,
    hideFloatingTrigger = false,
    noPadding = false,
    backgroundClassName = 'bg-slate-50 dark:bg-slate-950',
    sidebarOpen: externalSidebarOpen,
    onToggleSidebar: externalOnToggleSidebar,
}) {
    const { auth = {} } = usePage().props;
    const user = auth?.user;

    const handleMobileMenuToggle = () => {
        window.dispatchEvent(new CustomEvent('toggle-main-aside'));
    };

    return (
        <Box
            sx={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}
            className={`${backgroundClassName} text-slate-800 dark:text-slate-100 font-sans lg:pl-[92px]`}
        >
            {/* Floating Left Icon Rail + Click-to-Expand Sub-links Panel & Mobile Drawer */}
            <AppAsideBar
                showMobileFloatingTrigger={hideTopNav && !hideFloatingTrigger}
                externalOpen={externalSidebarOpen}
                onExternalToggle={externalOnToggleSidebar}
            />

            {/* Top Navigation Bar */}
            {!hideTopNav && (
                <AppBar
                    position="sticky"
                    elevation={0}
                    sx={{
                        bgcolor: 'rgba(255, 255, 255, 0.95)',
                        color: 'text.primary',
                        borderBottom: '1px solid',
                        borderColor: 'divider',
                        backdropFilter: 'blur(8px)',
                        zIndex: (theme) => theme.zIndex.drawer + 1,
                        '.dark &': {
                            bgcolor: 'rgba(15, 23, 42, 0.95)',
                            borderColor: 'rgba(255, 255, 255, 0.08)',
                            color: '#fff',
                        },
                    }}
                >
                    <Toolbar
                        sx={{
                            justifyContent: 'space-between',
                            gap: 2,
                            flexWrap: { xs: 'wrap', md: 'nowrap' },
                            py: 0.5,
                        }}
                    >
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                            {/* Mobile-only Drawer Trigger (Desktop uses the floating left rail) */}
                            <IconButton
                                color="inherit"
                                aria-label="open navigation menu"
                                edge="start"
                                onClick={handleMobileMenuToggle}
                                sx={{
                                    display: { xs: 'inline-flex', lg: 'none' },
                                    border: '1px solid',
                                    borderColor: 'divider',
                                    borderRadius: 2,
                                    p: 1,
                                    '.dark &': {
                                        borderColor: 'rgba(255,255,255,0.15)',
                                    },
                                }}
                                title="Open navigation menu"
                            >
                                <Menu size={18} />
                            </IconButton>

                            <Box
                                component={Link}
                                href="/order/list"
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 1.5,
                                    textDecoration: 'none',
                                    color: 'inherit',
                                }}
                            >
                                <Box
                                    component="img"
                                    src="/images/logo.png"
                                    alt="STT Logo"
                                    sx={{
                                        height: 32,
                                        width: 'auto',
                                        objectFit: 'contain',
                                        bgcolor: '#fff',
                                        borderRadius: 1,
                                    }}
                                />
                                <Box>
                                    <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                                        ShweTatar
                                    </Typography>
                                    <Typography
                                        variant="caption"
                                        sx={{
                                            fontSize: '0.65rem',
                                            color: 'text.secondary',
                                            display: 'block',
                                            lineHeight: 1,
                                        }}
                                    >
                                        Gold & Jewellery
                                    </Typography>
                                </Box>
                            </Box>
                        </Box>

                        {/* Header Actions or Title & User Profile */}
                        {headerActions ? (
                            <Box
                                sx={{
                                    width: { xs: '100%', md: 'auto' },
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    justifyContent: { xs: 'flex-start', md: 'flex-end' },
                                    gap: 1,
                                }}
                            >
                                {headerActions}
                            </Box>
                        ) : (
                            <Box sx={{ display: { xs: 'none', md: 'flex' }, alignItems: 'center', gap: 2 }}>
                                {title && (
                                    <Typography
                                        variant="caption"
                                        sx={{
                                            fontWeight: 700,
                                            letterSpacing: 0.5,
                                            textTransform: 'uppercase',
                                            color: 'text.secondary',
                                        }}
                                    >
                                        {title}
                                    </Typography>
                                )}
                                {user && (
                                    <Chip
                                        avatar={
                                            <Avatar sx={{ width: 24, height: 24 }}>
                                                <UserIcon size={14} />
                                            </Avatar>
                                        }
                                        label={user.name}
                                        variant="outlined"
                                        size="small"
                                    />
                                )}
                            </Box>
                        )}
                    </Toolbar>
                </AppBar>
            )}

            {/* Main Content Body */}
            <Box
                component="main"
                sx={{
                    flexGrow: 1,
                    p: noPadding ? 0 : { xs: 2, sm: 3 },
                    pl: noPadding
                        ? 0
                        : hideTopNav && !hideFloatingTrigger
                            ? { xs: 7, sm: 8, lg: 3 }
                            : { xs: 2, sm: 3 },
                    pt: noPadding ? 0 : hideTopNav ? { xs: 2, sm: 2.5 } : { xs: 2, sm: 3 },
                }}
            >
                {children}
            </Box>

            <CreatePromoteActionModal />
            <ItSatisfactionModal />
            <EmployeeSkillMatrixModal />
            <CreateTaskModal isGlobal={true} />
        </Box>
    );
}
