# spektralab-host: the engine as a child process (desktop/HOST-PROTOCOL.md).
include("${CMAKE_CURRENT_SOURCE_DIR}/../cmake/Codecs.cmake")
include("${CMAKE_CURRENT_SOURCE_DIR}/../cmake/InputCodecs.cmake")
include("${CMAKE_CURRENT_SOURCE_DIR}/../cmake/LensCorrection.cmake")
add_executable(spektralab-host
    main.cpp
    pair_source.cpp
    image_io.cpp
    input_formats.cpp
    lens_correction.cpp
    raw_profile.cpp
    output.cpp
    output_codecs.cpp
    platform.cpp
    stb_impl.cpp
    tiff_ifd.cpp
    white_balance.cpp
)
target_compile_features(spektralab-host PRIVATE cxx_std_20)
target_include_directories(spektralab-host PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}"
    "${CMAKE_CURRENT_SOURCE_DIR}/../include"
    "${CMAKE_CURRENT_SOURCE_DIR}/../src"
    "${CMAKE_CURRENT_SOURCE_DIR}/../third_party/stb")
target_link_libraries(spektralab-host PRIVATE spk_image_io spk_libraw spektralab_engine spektralab_core spk_codec_jpeg spk_codec_png spk_codec_webp spk_input_codecs spk_lens)
include("${CMAKE_CURRENT_SOURCE_DIR}/../cmake/RawCandidate.cmake")
if(DEFINED SPEKTRALAB_HOST_VERSION)
    target_compile_definitions(spektralab-host PRIVATE SPEKTRALAB_HOST_VERSION="${SPEKTRALAB_HOST_VERSION}")
endif()

if(BUILD_TESTING)
    add_executable(spk_host_camera_exposure ../tests/host_camera_exposure.cpp)
    target_include_directories(spk_host_camera_exposure PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}")
    target_compile_features(spk_host_camera_exposure PRIVATE cxx_std_20)
    if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
        target_link_options(spk_host_camera_exposure PRIVATE -static)
    endif()
    add_test(NAME spk_host_camera_exposure COMMAND spk_host_camera_exposure)
    add_executable(spk_host_raw_tone ../tests/host_raw_tone.cpp)
    target_include_directories(spk_host_raw_tone PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../src")
    target_compile_features(spk_host_raw_tone PRIVATE cxx_std_20)
    target_link_libraries(spk_host_raw_tone PRIVATE spektralab_core spk_libraw)
    if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
        target_link_options(spk_host_raw_tone PRIVATE -static)
    endif()
    add_test(NAME spk_host_raw_tone COMMAND spk_host_raw_tone)
    find_package(Python3 QUIET COMPONENTS Interpreter)
    if(Python3_Interpreter_FOUND)
        foreach(workflow source colour proof paper_morph instant_paper material_detail cineon film_edge pair no_film no_film_upstream local_masks exposure_hold creative_lut selftest view_seed view_cancel hybrid optical_diffusion camera_exposure)
            add_test(NAME spk_host_${workflow}_workflow COMMAND "${Python3_EXECUTABLE}"
                "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_${workflow}.py"
                --host "$<TARGET_FILE:spektralab-host>" --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources")
            set_tests_properties(spk_host_${workflow}_workflow PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu
                ENVIRONMENT "PYTHONIOENCODING=utf-8")
        endforeach()
        if(WIN32)
            add_test(NAME spk_host_png_xmp_workflow COMMAND "${Python3_EXECUTABLE}"
                "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_png_xmp.py"
                --host "$<TARGET_FILE:spektralab-host>" --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources")
            set_tests_properties(spk_host_png_xmp_workflow PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu
                ENVIRONMENT "PYTHONIOENCODING=utf-8")
        endif()
        add_test(NAME spk_host_cpu_camera_exposure COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_camera_exposure.py" --host "$<TARGET_FILE:spektralab-host>"
            --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources" --cpu)
        set_tests_properties(spk_host_cpu_camera_exposure PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu
            ENVIRONMENT "PYTHONIOENCODING=utf-8")
        add_test(NAME spk_host_cpu_colour COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_colour.py" --host "$<TARGET_FILE:spektralab-host>"
            --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources" --cpu)
        set_tests_properties(spk_host_cpu_colour PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu
            ENVIRONMENT "PYTHONIOENCODING=utf-8")
        add_test(NAME spk_host_cpu_paper_morph COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_paper_morph.py" --host "$<TARGET_FILE:spektralab-host>"
            --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources" --cpu)
        set_tests_properties(spk_host_cpu_paper_morph PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu
            ENVIRONMENT "PYTHONIOENCODING=utf-8")
        add_test(NAME spk_host_cpu_view_seed COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_view_seed.py" --host "$<TARGET_FILE:spektralab-host>"
            --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources" --cpu)
        add_test(NAME spk_host_cpu_view_cancel COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_view_cancel.py" --host "$<TARGET_FILE:spektralab-host>"
            --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources" --cpu)
        set_tests_properties(spk_host_cpu_view_cancel PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu
            ENVIRONMENT "PYTHONIOENCODING=utf-8")
        add_test(NAME spk_host_cpu_optical_diffusion COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_optical_diffusion.py" --host "$<TARGET_FILE:spektralab-host>"
            --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources" --cpu)
        set_tests_properties(spk_host_cpu_optical_diffusion PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu)
    endif()
    add_executable(spk_host_lens ../tests/host_lens.cpp lens_correction.cpp platform.cpp)
    target_compile_features(spk_host_lens PRIVATE cxx_std_20)
    target_include_directories(spk_host_lens PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../src")
    target_link_libraries(spk_host_lens PRIVATE spk_lens spektralab_core)
    if(WIN32)
        target_link_libraries(spk_host_lens PRIVATE shell32)
    endif()
    if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
        target_link_options(spk_host_lens PRIVATE -static)
    endif()
    add_test(NAME spk_host_lens COMMAND spk_host_lens "${CMAKE_CURRENT_BINARY_DIR}/lens-tests")
    add_executable(spk_host_camera_curve ../tests/host_camera_curve.cpp raw_profile.cpp tiff_ifd.cpp platform.cpp)
    target_compile_features(spk_host_camera_curve PRIVATE cxx_std_20)
    target_include_directories(spk_host_camera_curve PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../src")
    target_link_libraries(spk_host_camera_curve PRIVATE spektralab_core)
    if(WIN32)
        target_link_libraries(spk_host_camera_curve PRIVATE shell32)
    endif()
    if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
        target_link_options(spk_host_camera_curve PRIVATE -static)
    endif()
    add_test(NAME spk_host_camera_curve COMMAND spk_host_camera_curve)
    add_executable(spk_host_inputs ../tests/host_inputs.cpp image_io.cpp input_formats.cpp lens_correction.cpp platform.cpp
        stb_impl.cpp tiff_ifd.cpp white_balance.cpp)
    target_compile_features(spk_host_inputs PRIVATE cxx_std_20)
    target_include_directories(spk_host_inputs PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../src"
        "${CMAKE_CURRENT_SOURCE_DIR}/../third_party/stb")
    target_link_libraries(spk_host_inputs PRIVATE spk_image_io spk_libraw spk_input_codecs spk_lens spektralab_core)
    if(WIN32)
        target_link_libraries(spk_host_inputs PRIVATE shell32 ole32 propsys)
    endif()
    if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
        target_link_options(spk_host_inputs PRIVATE -static)
    endif()
    add_test(NAME spk_host_inputs COMMAND spk_host_inputs "${CMAKE_CURRENT_BINARY_DIR}/input-tests"
        "${SPEKTRALAB_INPUT_CODEC_PREFIX}/share/spektralab-input-codecs/tests/with-alpha-512x512.heic")
    add_executable(spk_host_neutral ../tests/host_neutral.cpp white_balance.cpp)
    target_compile_features(spk_host_neutral PRIVATE cxx_std_20)
    target_include_directories(spk_host_neutral PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../src")
    target_link_libraries(spk_host_neutral PRIVATE spk_libraw)
    if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
        target_link_options(spk_host_neutral PRIVATE -static)
    endif()
    add_test(NAME spk_host_neutral COMMAND spk_host_neutral)
    # Decoder-level neutral-patch check, independent of private RAW files.
    if(Python3_Interpreter_FOUND)
        add_executable(spk_host_wb_decode ../tests/host_wb_decode.cpp white_balance.cpp)
        target_compile_features(spk_host_wb_decode PRIVATE cxx_std_20)
        target_include_directories(spk_host_wb_decode PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../src")
        target_link_libraries(spk_host_wb_decode PRIVATE spk_image_io spk_libraw)
        if(NOT WIN32)
            target_link_libraries(spk_host_wb_decode PRIVATE Threads::Threads)
        endif()
        if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
            target_link_options(spk_host_wb_decode PRIVATE -static)
        endif()
        add_test(NAME spk_host_wb_decode COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_wb_decode.py" "$<TARGET_FILE:spk_host_wb_decode>")
        set_tests_properties(spk_host_wb_decode PROPERTIES TIMEOUT 120)
    endif()
    add_executable(spk_host_pair_source ../tests/host_pair_source.cpp pair_source.cpp platform.cpp)
    target_compile_features(spk_host_pair_source PRIVATE cxx_std_20)
    target_include_directories(spk_host_pair_source PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../src")
    target_link_libraries(spk_host_pair_source PRIVATE spektralab_core)
    if(WIN32)
        target_link_libraries(spk_host_pair_source PRIVATE shell32)
    endif()
    if(SPEKTRALAB_STATIC_RUNTIME AND CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
        target_link_options(spk_host_pair_source PRIVATE -static-libstdc++ -static-libgcc)
        if(MINGW)
            target_link_options(spk_host_pair_source PRIVATE -static)
        endif()
    endif()
    add_test(NAME spk_host_pair_source COMMAND spk_host_pair_source)
    add_executable(spk_host_codecs ../tests/host_codecs.cpp output.cpp output_codecs.cpp platform.cpp stb_impl.cpp
        image_io.cpp input_formats.cpp lens_correction.cpp tiff_ifd.cpp white_balance.cpp)
    target_compile_features(spk_host_codecs PRIVATE cxx_std_20)
    target_include_directories(spk_host_codecs PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/../include"
        "${CMAKE_CURRENT_SOURCE_DIR}/../src" "${CMAKE_CURRENT_SOURCE_DIR}/../third_party/stb")
    target_link_libraries(spk_host_codecs PRIVATE spk_image_io spk_libraw spektralab_engine spektralab_core spk_codec_jpeg spk_codec_png spk_codec_webp spk_input_codecs spk_lens)
    if(WIN32)
        target_link_libraries(spk_host_codecs PRIVATE shell32 ole32 propsys)
    endif()
    if(SPEKTRALAB_STATIC_RUNTIME AND CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
        target_link_options(spk_host_codecs PRIVATE -static-libstdc++ -static-libgcc)
        if(MINGW)
            target_link_options(spk_host_codecs PRIVATE -static)
        endif()
    endif()
    add_test(NAME spk_host_codecs COMMAND spk_host_codecs "${CMAKE_CURRENT_SOURCE_DIR}/../resources"
        "${CMAKE_CURRENT_BINARY_DIR}/codec-test-output")
endif()
if(BUILD_TESTING AND Python3_Interpreter_FOUND)
    foreach(processor cpu gpu)
        set(extra_args "")
        if(processor STREQUAL "cpu")
            set(extra_args --cpu)
        endif()
        add_test(NAME spk_host_upstream_20261122_${processor} COMMAND "${Python3_EXECUTABLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/../tests/host_upstream_20261122.py"
            --host "$<TARGET_FILE:spektralab-host>" --resources "${CMAKE_CURRENT_BINARY_DIR}/../resources" ${extra_args} --stocks)
        set_tests_properties(spk_host_upstream_20261122_${processor} PROPERTIES TIMEOUT 180 RESOURCE_LOCK spektralab_gpu ENVIRONMENT "PYTHONIOENCODING=utf-8")
    endforeach()
endif()
if(WIN32)
    target_link_libraries(spektralab-host PRIVATE ws2_32 shell32 ole32 propsys)
endif()
if(SPEKTRALAB_STATIC_RUNTIME AND CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
    target_link_options(spektralab-host PRIVATE -static-libstdc++ -static-libgcc)
    if(MINGW)
        target_link_options(spektralab-host PRIVATE -static)
    endif()
endif()
