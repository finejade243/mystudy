@echo off
chcp 65001 >nul
title MyStudy 个人学习管理系统
cd /d "%~dp0"
echo ============================================
echo  MyStudy 个人学习管理系统
echo  浏览器访问: http://localhost:8080
echo  (手机同一WiFi访问: http://本机IP:8080)
echo  关闭此窗口即停止服务
echo ============================================
python -m http.server 8080
pause
