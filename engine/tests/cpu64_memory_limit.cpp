#include <windows.h>
#include <psapi.h>
#include <string>
#include <iostream>
std::wstring quote(const std::wstring& s){std::wstring o=L"\"";size_t bs=0;for(auto c:s){if(c==L'\\'){++bs;continue;}if(c==L'\"'){o.append(bs*2+1,L'\\');o+=c;}else{o.append(bs,L'\\');o+=c;}bs=0;}o.append(bs*2,L'\\');return o+L'\"';}
int wmain(int argc,wchar_t** argv){
 wchar_t exe[32768],limit[32];if(!GetEnvironmentVariableW(L"CPU_TEST_HOST",exe,32768)||!GetEnvironmentVariableW(L"CPU_TEST_LIMIT_MIB",limit,32))return 125;
 auto job=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION info{};info.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_PROCESS_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;info.ProcessMemoryLimit=std::stoull(limit)*1024*1024;
 if(!SetInformationJobObject(job,JobObjectExtendedLimitInformation,&info,sizeof(info)))return 125;
 std::wstring cmd=quote(exe);for(int i=1;i<argc;i++)cmd+=L" "+quote(argv[i]);
 STARTUPINFOW si{};si.cb=sizeof(si);si.dwFlags=STARTF_USESTDHANDLES;si.hStdInput=GetStdHandle(STD_INPUT_HANDLE);si.hStdOutput=GetStdHandle(STD_OUTPUT_HANDLE);si.hStdError=GetStdHandle(STD_ERROR_HANDLE);PROCESS_INFORMATION pi{};
 if(!CreateProcessW(exe,cmd.data(),nullptr,nullptr,TRUE,CREATE_SUSPENDED|CREATE_NO_WINDOW,nullptr,nullptr,&si,&pi))return 125;
 if(!AssignProcessToJobObject(job,pi.hProcess)){TerminateProcess(pi.hProcess,125);return 125;}ResumeThread(pi.hThread);CloseHandle(pi.hThread);
 size_t peak=0;while(WaitForSingleObject(pi.hProcess,250)==WAIT_TIMEOUT){PROCESS_MEMORY_COUNTERS_EX m{};m.cb=sizeof(m);if(GetProcessMemoryInfo(pi.hProcess,(PROCESS_MEMORY_COUNTERS*)&m,sizeof(m)))peak=std::max(peak,size_t(m.PeakPagefileUsage));}
 DWORD code=125;GetExitCodeProcess(pi.hProcess,&code);std::cerr<<"CPU_TEST_PEAK_COMMIT_BYTES="<<peak<<" LIMIT_MIB="<<std::string(limit,limit+wcslen(limit))<<"\n";CloseHandle(pi.hProcess);CloseHandle(job);return code;
}
